// Replays a flow's steps one after another, in the order they are listed
// (src/autorun.js starts it on page load or URL change). Each step's delay counts from the previous
// action (the first one from page load); then it waits for its element and clicks it (a real mouse
// click, sent by the service worker) or fills it; a redirect step has the worker open its address instead. When the
// page goes away the worker goes on in the next one (goOn there). Wrapped in a block so the side panel's Play button can inject this file again on
// pages opened before the extension loaded, without redeclaring anything.
// Loaded after match.js, records-data.js (defaultSettings), overlay.js (the bar and step rows) and selector.js.
// An older copy (a tab opened before the extension was updated), which can't follow a run to another page, is replaced.
if (!globalThis.autoFlowRun?.follows) {
    const {bar: openBar, clock, stepText, stepRow, textButton, t, reducedMotion, scrollToView, pointIn, COLORS, LIST} = globalThis.autoFlowOverlay
    // A disabled element swallows click() without dispatching an event at all.
    // aria-busy means the page is already working on it.
    function isClickable(element) {
        return element.isConnected
            && !element.disabled
            && element.getAttribute("aria-disabled") !== "true"
            && element.getAttribute("aria-busy") !== "true"
    }

    // A selector must point at exactly one element: with several matches there is no
    // telling which one the user meant, so the step waits (and then fails) instead.
    const {query, count} = globalThis.autoFlowSelector

    function findClickable(selector) {
        const element = query(selector)
        return element && isClickable(element) ? element : null
    }

    // Resolves with the element once it exists and is clickable, or null on timeout.
    function waitFor(selector, timeout) {
        return new Promise(resolve => {
            const found = findClickable(selector)
            if (found) return resolve(found)
            const observer = new MutationObserver(() => {
                const element = findClickable(selector)
                if (element) done(element)
            })
            const timer = setTimeout(() => done(null), timeout)
            // Changes inside a shadow DOM don't reach the observer: look again now and then too.
            const poll = setInterval(() => {
                const element = findClickable(selector)
                if (element) done(element)
            }, 250)
            function done(element) {
                observer.disconnect()
                clearTimeout(timer)
                clearInterval(poll)
                resolve(element)
            }
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ["disabled", "aria-disabled", "aria-busy"]
            })
        })
    }

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

    // Frameworks like React track an input's value through the native setter and only
    // notice a change from the input/change events, so assigning .value alone is lost.
    function fill(element, value) {
        element.focus()
        if (element.isContentEditable) {
            element.textContent = value
        } else {
            const proto = Object.getPrototypeOf(element)
            Object.getOwnPropertyDescriptor(proto, "value").set.call(element, value)
        }
        element.dispatchEvent(new Event("input", {bubbles: true}))
        element.dispatchEvent(new Event("change", {bubbles: true}))
    }

    // The real click on its way: where it lands, in viewport pixels.
    let own = null
    // For autorun.js. own: whether a mouse event is a step's real click. last: such a click is the page's
    // last input (autorun.js clears it when the user clicks or types).
    const ownClick = globalThis.autoFlowClick = {
        own: e => !!own && Math.abs(e.clientX - own.x) <= 2 && Math.abs(e.clientY - own.y) <= 2,
        last: false,
    }

    // Waits until the element stays in place for ms; false when it keeps moving. Timers, not frames: a page that
    // isn't drawn has none.
    async function still(element, ms) {
        const place = () => {
            const {left, top, width, height} = element.getBoundingClientRect()
            return [left, top, width, height, innerWidth, innerHeight].join()
        }
        const start = performance.now()
        let last = place(), since = start
        while (performance.now() - start < 1500 + ms) {
            await sleep(50)
            const now = place()
            if (now !== last) [last, since] = [now, performance.now()]
            else if (performance.now() - since >= ms) return true
        }
        return false
    }

    const ANSWER_MS = 2000
    // A run's real clicks: the service worker sends them through chrome.debugger, over a port that lasts as long
    // as the run; closing it ends the debugging (see "real-click" in service_worker.js).
    // click(find, pass, ready, act): find() gives the element, pass is the bar's, ready() waits while paused and is false
    // once stopped, act() is called right before the press. Resolves with "" (clicked), "stopped", "unsure" (pressed,
    // but nothing tells whether it arrived) or why it couldn't: refused, canceled, hidden, covered, timeout.
    function realClicks() {
        let port = null, asked = 0
        let off = "" // why the rest of the run does without
        const answers = new Map()
        function open() {
            const opened = chrome.runtime.connect({name: "real-click"})
            opened.onMessage.addListener(m => {
                if (m.canceled) off = "canceled"
                else answers.get(m.id)?.(m)
            })
            opened.onDisconnect.addListener(() => {
                if (port === opened) port = null
                for (const answer of answers.values()) answer({error: off || "refused"})
            })
            return opened
        }
        const ask = (op, point) => new Promise(resolve => {
            const id = ++asked
            const answer = reply => {
                clearTimeout(timer)
                answers.delete(id)
                resolve(reply)
            }
            const timer = setTimeout(() => answer({error: "timeout"}), ANSWER_MS)
            answers.set(id, answer)
            try {
                port ??= open()
                port.postMessage({id, op, ...point})
            } catch { // the extension was reloaded or updated
                answer({error: "refused", unsent: true})
            }
        })
        function close() {
            port?.disconnect()
            port = null
        }
        async function click(find, pass, ready, act) {
            if (off) return off
            if (document.hidden) return "hidden" // Chrome holds the mouse events of a tab that isn't shown
            const attached = await ask("attach")
            if (attached.error) {
                off ||= attached.error
                close()
                return off
            }
            let moves = [], pressed = false
            const onMove = e => { if (e.isTrusted) moves.push(ownClick.own(e)) }
            const onDown = e => { if (e.isTrusted && ownClick.own(e)) pressed = true }
            window.addEventListener("pointermove", onMove, true)
            window.addEventListener("pointerdown", onDown, true)
            try {
                for (let i = 0; i < 3; i++) {
                    const element = find()
                    // Covered where it was (a fixed header, a scrolled box): try it in the middle of the page.
                    if (i) element.scrollIntoView({block: "center", inline: "nearest", behavior: "instant"})
                    else scrollToView(element)
                    // Chrome's notice pushes the page down as it opens.
                    if (!await still(element, attached.fresh && !i ? 300 : 100)) continue
                    if (!await ready()) return "stopped"
                    pass(ownClick.own)
                    own = pointIn(element)
                    if (!own) continue
                    const {offsetLeft, offsetTop, scale} = visualViewport
                    const point = {x: (own.x - offsetLeft) * scale, y: (own.y - offsetTop) * scale}
                    moves = []
                    const moved = await ask("move", point)
                    if (moved.error) return off || moved.error
                    // The pointer landed elsewhere, or the page changed under it: nothing was pressed yet.
                    if (moves.length && !moves.includes(true)) continue
                    const now = pointIn(element)
                    if (!now || !ownClick.own({clientX: now.x, clientY: now.y})) continue
                    if (!await ready()) return "stopped"
                    await act()
                    ownClick.last = true
                    const sent = await ask("press", point)
                    if (!sent.error || pressed) return ""
                    return sent.unsent ? off || sent.error : "unsure"
                }
                return "covered"
            } finally {
                own = null
                pass(null)
                window.removeEventListener("pointermove", onMove, true)
                window.removeEventListener("pointerdown", onDown, true)
            }
        }
        return {click, close}
    }

    // A flow that ends up back on the same page (e.g. a form that reloads the page after it is submitted)
    // would otherwise run forever, so an auto-run stops after some attempts in a row (attempts, the
    // page's attemptsTracker). A flow that fails before it did anything starts its count over.
    const flowKey = ({source}) => source ? attemptsKey(source.url, source.id) : ""

    // The steps of a run under the bar: 4 rows visible, sliding up as the run moves on,
    // each with its state and its delay: dimmed while pending, counting down to 0 while it runs,
    // the full delay again once it ends. Once the delay is over and the element still isn't
    // ready, the timer counts the wait up in amber and a line under the row says why, live.
    // A failed step keeps its timer where it stopped and shows its error under the row.
    // hover(find): outlines the element of the row under the mouse, null for none.
    function stepList(parent, steps, hover) {
        const {visible: VISIBLE} = LIST
        // The list slides to the current step, unless the system asks for less motion.
        const slide = reducedMotion() ? "" : ".25s ease"
        const view = document.createElement("div")
        view.style.cssText = `overflow:hidden;transition:height ${slide};font:${LIST.font};color:${COLORS.list}`
        const track = document.createElement("div")
        track.style.cssText = `position:relative;transition:transform ${slide}`
        const MARK = {pending: "·", running: "▶", done: "✓", left: "✗", error: "!"} // left: not played
        const COLOR = {pending: COLORS.pending, running: COLORS.text, done: COLORS.done, left: COLORS.wait, error: COLORS.error}
        let hovered = -1, released = false
        const rows = steps.map(({action, selector}, i) => {
            // The line, then under it why it waits, or its error with the fix button (indented).
            const row = document.createElement("div")
            row.style.cssText = "display:flex;flex-direction:column;gap:4px"
            const {line, mark, time} = stepRow(stepText(action, i + 1, selector), Number(steps[i].delay) || 0, "")
            line.title = selector
            // Only the mouse itself moving picks a row while the list slides: a row sliding under a still mouse doesn't.
            // Once it scrolls freely, the row that comes under the mouse counts.
            const over = () => {
                if (hovered === i) return
                hovered = i
                hover(action === "redirect" ? null : () => query(selector))
            }
            row.addEventListener("mousemove", over)
            row.addEventListener("mouseenter", () => { if (released) over() })
            time.style.opacity = ".5"
            const detail = document.createElement("div")
            detail.style.cssText = "display:none;padding-left:16px;max-width:500px;white-space:normal;" +
                "word-break:break-all;font:12px/1.4 system-ui,sans-serif"
            row.append(line, detail)
            track.append(row)
            return {row, line, mark, time, detail}
        })
        view.addEventListener("mouseleave", () => {
            hovered = -1
            hover(null)
        })
        view.append(track)
        parent.append(view)
        const paint = (i, state) => {
            rows[i].mark.textContent = MARK[state]
            rows[i].line.style.color = COLOR[state]
        }
        rows.forEach((_, i) => paint(i, "pending"))

        // The current step is the second row (the one before it stays in view), kept in range so
        // the last rows don't slide past the end. Rows with a detail line are taller, so the
        // view's height and offset are measured, not counted.
        let current = -1
        function layout() {
            if (!rows.length || released) return
            const first = Math.max(0, Math.min(current - 1, steps.length - VISIBLE))
            const last = rows[Math.min(steps.length, first + VISIBLE) - 1].row
            const top = rows[first].row.offsetTop
            view.style.height = `${last.offsetTop + last.offsetHeight - top}px`
            track.style.transform = `translateY(${-top}px)`
        }
        function setDetail(i, ...nodes) {
            rows[i].detail.replaceChildren(...nodes)
            rows[i].detail.style.display = nodes.length ? "block" : "none"
            layout()
        }
        layout()

        // mode: "delay" counts the delay down, "wait" counts the wait for the element up.
        let mode = "delay", startedAt = 0, frame = 0, pausedAt = 0, selector = "", reasonAt = 0
        const delayOf = i => Number(steps[i].delay) || 0
        const tick = () => {
            const now = performance.now()
            const row = rows[current]
            if (mode === "wait") {
                row.time.textContent = clock(now - startedAt)
                // Re-checked a few times a second, not every frame (it queries the page).
                if (now - reasonAt > 200) {
                    reasonAt = now
                    row.detail.textContent = t("onpage.waiting", {reason: waitReason(selector)})
                }
            } else {
                row.time.textContent = clock(delayOf(current) - (now - startedAt))
            }
            frame = requestAnimationFrame(tick)
        }
        const reset = i => {
            rows[i].time.style.color = ""
            setDetail(i)
        }
        return {
            start(i) {
                current = i
                mode = "delay"
                startedAt = performance.now()
                pausedAt = 0
                paint(i, "running")
                rows[i].time.style.opacity = "1"
                layout()
                cancelAnimationFrame(frame)
                tick()
            },
            // The delay is over and the element isn't ready yet.
            waiting(i, sel) {
                mode = "wait"
                selector = sel
                startedAt = performance.now()
                reasonAt = 0
                rows[i].time.style.color = COLORS.wait
                rows[i].detail.style.color = COLORS.wait
                setDetail(i, document.createTextNode(t("onpage.waiting", {reason: waitReason(sel)})))
                cancelAnimationFrame(frame)
                if (!pausedAt) tick()
                else pausedAt = performance.now()
            },
            finish(i, state, why, color = COLOR[state]) {
                cancelAnimationFrame(frame)
                rows[i].time.textContent = clock(delayOf(i))
                reset(i)
                paint(i, state)
                if (!why) return
                rows[i].detail.style.color = color
                setDetail(i, document.createTextNode(why))
            },
            // The step failed: its timer stops where it is, and its error shows under it in red.
            // onFix (optional) adds the "Open flow to fix" button.
            fail(i, message, onFix) {
                cancelAnimationFrame(frame)
                paint(i, "error")
                rows[i].time.style.color = COLOR.error
                const box = document.createElement("div")
                box.style.cssText = `display:flex;align-items:center;gap:8px;background:${COLORS.errorBg};color:${COLORS.text};` +
                    "padding:6px 6px 6px 10px;border-radius:4px;font-size:13px"
                const text = document.createElement("span")
                text.style.cssText = "flex:1;min-width:0"
                // The quoted selector in bold, the rest as plain text (every language keeps the ASCII quotes).
                message.split(/("[^]*")/).forEach((part, k) => {
                    if (!part) return
                    if (k % 2) {
                        const strong = document.createElement("b")
                        strong.textContent = part
                        text.append(strong)
                    } else text.append(part)
                })
                box.append(text)
                if (onFix) box.append(textButton(t("onpage.openFix"),
                    `background:${COLORS.text};color:${COLORS.errorBg};padding:3px 10px;white-space:nowrap`, onFix, true))
                rows[i].detail.style.color = ""
                setDetail(i, box)
            },
            stop() {
                cancelAnimationFrame(frame)
            },
            // The run is over: same height, but the list scrolls freely instead of sliding.
            release() {
                if (!rows.length) return
                layout()
                const top = -parseFloat(track.style.transform.replace(/[^-\d.]/g, "") || 0)
                released = true
                track.style.transition = "none"
                track.style.transform = "none"
                view.style.overflowY = "auto"
                view.scrollTop = top
            },
            // The running step's timer stands still while the run is paused.
            pause(paused) {
                if (current < 0) return
                if (paused) {
                    pausedAt = performance.now()
                    cancelAnimationFrame(frame)
                } else if (pausedAt) {
                    startedAt += performance.now() - pausedAt
                    pausedAt = 0
                    tick()
                }
            },
        }
    }

    function whyMissing(selector) {
        const n = count(selector)
        if (n < 0) return t("onpage.invalid", {selector})
        if (n > 1) return t("onpage.many", {selector, count: n})
        if (n === 1) return t("onpage.disabled", {selector})
        return t("onpage.none", {selector})
    }

    // The short form shown live under a step that waits.
    function waitReason(selector) {
        const n = count(selector)
        if (n > 1) return t("onpage.waitMany", {count: n})
        if (n === 1) return t("onpage.waitDisabled")
        return t("onpage.waitNone")
    }

    // "Open flow to fix": the service worker stores the fix request (the side panel reads it when it
    // opens) and opens the side panel. Resolves true once the side panel opened.
    async function openFix(source, message) {
        try {
            const answer = await chrome.runtime.sendMessage({type: "fix-step", fix: {...source, field: "selector", message}})
            return !!answer?.opened
        } catch {
            return false
        }
    }

    // which: what started the run ("all" or "<url>\n<flowId>"), reported to the
    // service worker so the side panel shows that tab locked until the run ends.
    // settings: the Settings page's values, handed in by the service worker (auto-run) or the side panel
    // (Play), since content scripts can't read chrome.storage.local (see service_worker.js).
    // manual: false for an auto-run, which plays like any other and also has the two options below it.
    // onStep (a run whose caller waits for the result, autoFlowPlay in service_worker.js): told
    // how many steps ran after each one. A failed step then ends the run, which resolves with
    // {end: "failed", step, reason}, instead of waiting for "Open flow to fix".
    // flows (auto-run): each flow's name and own max attempts, by attemptsKey.
    // attempts (auto-run): autorun.js's attemptsTracker.
    // applies (auto-run): asked as each step starts; false once the site moved to a URL its flow isn't for.
    // done: how many of the steps ran already, in the document this run goes on from.
    // counts: how many times each flow started so far in a run that went through other pages, by attemptsKey.
    // next: with no steps, the page the run should be at: waited for, and an error when it doesn't come.
    async function run(steps, {flows, attempts, manual, which = "all", settings = {}, onStep = null, applies = null, done = 0, counts = {}, next = null}) {
        // The Settings page's values over the defaults (defaultSettings in records-data.js, loaded
        // before this file); a flow's own max attempts wins. A step whose element never shows up
        // fails after stepTimeout seconds.
        globalThis.autoFlowI18n.use(settings?.language) // the bar's language
        const defaults = defaultSettings()
        const stepTimeout = (settings?.stepTimeout || defaults.stepTimeout) * 1000
        // An auto-run's flows that did something (counted once), and those at their limit: not played, named in
        // the bar at the end, while the others still are.
        const acted = new Set(), over = new Set()
        // The flow it was at when the page went away counted there.
        if (done && steps[done] && flowKey(steps[done - 1]) === flowKey(steps[done])) acted.add(flowKey(steps[done]))
        const stoppedTexts = []
        let played = steps.length ? done : 0
        function flowEnded(key) {
            if (!acted.has(key) && !over.has(key)) attempts?.reset(key)
        }
        const send = async message => {
            try { return await chrome.runtime.sendMessage(message) } catch { return null } // the extension was updated
        }
        let left = false // the run goes on in another document or tab, so its end isn't told
        // Every run shows the bar and can be stopped; every wait races the Stop.
        let stopped = false, stop
        const stopping = new Promise(resolve => { stop = resolve })
        const stopRun = () => { stopped = true; stop(null) }
        // Pause holds the run between steps and freezes the delay countdown; Resume goes on from there.
        let paused = false, pauseChanged = () => {}
        const nextPauseChange = () => new Promise(resolve => { pauseChanged = resolve })
        let at = 0 // the step the bar shows
        // An auto-run's bar says so, and which flow it is at, over the run's state.
        const say = text => bar.set(manual ? text : t("onpage.autoRun", {flow: steps[at] && flows[flowKey(steps[at])]?.name || "Auto Flow"}) + "\n" + text)
        const show = () => say(t(paused ? "onpage.paused" : "onpage.playing", {n: at + 1, total: steps.length}))
        const bar = openBar("", stopRun, () => {
            paused = !paused
            bar.setPaused(paused)
            list.pause(paused)
            show()
            pauseChanged()
        })
        const list = stepList(bar.bar, steps, bar.hover)
        const clicks = realClicks()
        // Set when the run ends on "Open flow to fix": "" closes the bar at once, a text stays in it.
        let ending = null
        let failed = null // onStep's result for a failed step
        let arrived = false // the next page came without a load
        async function untilResumed() {
            while (paused && !stopped) await Promise.race([nextPauseChange(), stopping])
        }
        async function wait(ms) {
            let left = ms
            while (left > 0 && !stopped) {
                await untilResumed()
                if (stopped) break
                const from = performance.now()
                await Promise.race([sleep(left), stopping, nextPauseChange()])
                left -= performance.now() - from
            }
        }
        // Stopped with the error, until the user stops it or opens the flow to fix it; a caller that waits for the
        // result gets it instead. i: the failed step; without it, the page itself is the wrong one.
        async function fail(message, i) {
            send({type: "play-failed"}) // a load from here on starts over
            if (onStep) {
                failed = {end: "failed", step: (i ?? done) + 1, reason: message}
                return
            }
            let fix
            const fixing = new Promise(resolve => { fix = resolve })
            bar.setPaused(true, true)
            if (i === undefined) {
                say(t("onpage.pausedReason", {reason: message}))
                return void await stopping
            }
            const {source} = steps[i]
            list.fail(i, t("onpage.stepFailed", {n: i + 1, reason: message}), source && fix)
            say(t("onpage.pausedFailed", {n: i + 1, total: steps.length}))
            bar.setTip(t("onpage.failedTip", {n: i + 1}))
            await Promise.race([fixing, stopping])
            if (stopped) return
            ending = await openFix(source, message) ? "" : t("onpage.clickIcon", {n: source.index + 1})
        }
        // Waits for the page to change under the run. True: it did in this document; a load ends this one instead.
        // False: stopped, or nothing came in the time a step has for its element (not counted while a page loads).
        async function change(arrived) {
            for (let waited = 0; !stopped; waited += 100) {
                if (arrived()) return true
                if (waited >= stepTimeout && !await send({type: "tab-loading"})) return false
                await wait(100)
            }
            return false
        }
        // The document goes away: the worker goes on from here. Nothing stays in a page Chrome may show again as it was.
        function leave() {
            left = true
            stopRun()
            bar.close()
        }
        window.addEventListener("pagehide", leave)
        window.__autoFlowPlaying = true
        globalThis.autoFlowStop = stopRun // the side panel's Stop, same as the bar's
        // flows: an auto-run's, for the worker to go on with; the others gave it theirs before.
        send({type: "play-started", which, ...(manual ? {} : {url: location.href, flows: [...new Map(steps.map(s => [flowKey(s), s.source])).values()]})})
        try {
            let from = "" // the address the last step acted at
            for (const [i, step] of steps.entries()) {
                const {selector, delay, action, value, source} = step
                const key = flowKey(step)
                if (i < done) {
                    list.finish(i, "done")
                    continue
                }
                if (i && flowKey(steps[i - 1]) !== key) flowEnded(flowKey(steps[i - 1]))
                if (over.has(key) || applies && !applies(step)) {
                    list.finish(i, "left")
                    continue
                }
                const label = `step ${i + 1}/${steps.length} (${selector})`
                await untilResumed()
                if (stopped) break
                at = i
                show()
                list.start(i)
                const address = action === "redirect"
                if (!address) bar.mark.show(() => query(selector)) // from its delay on
                if (delay) await wait(delay)
                if (stopped) break
                // An invalid selector fails at once: waiting can't fix it.
                const invalid = address || count(selector) < 0
                let element = invalid ? null : findClickable(selector)
                if (!element && !invalid) {
                    list.waiting(i, selector)
                    element = await Promise.race([waitFor(selector, stepTimeout), stopping])
                }
                await untilResumed() // paused while looking for it: act only after Resume
                if (stopped) break
                // A step whose element isn't there stops the run where it is, with the error under
                // its row, until the user opens the flow to fix it or stops.
                const to = address && redirectUrl(selector, location.href)
                if (address ? !to : !element) {
                    flowEnded(key)
                    await fail(address ? t("onpage.badAddress", {selector}) : whyMissing(selector), i)
                    break
                }
                if (!acted.has(key)) {
                    const {name, maxAttempts = settings?.maxAttempts || defaults.maxAttempts} = flows[key] || {}
                    const runs = Math.max(attempts?.count(key) || 0, counts[key] || 0)
                    if (runs >= maxAttempts) {
                        console.warn(`Auto Flow: a flow stopped after ${runs} attempts in a row`)
                        over.add(key)
                        stoppedTexts.push(t("onpage.stoppedAfter", {flow: name || "Auto Flow", count: runs}))
                        list.finish(i, "left")
                        bar.mark.clear()
                        continue
                    }
                }
                from = location.href
                // Right before the action: the page may navigate inside it. The worker knows first, so the next page
                // never runs the step again.
                const act = async () => {
                    if (!address) await send({type: "play-step", source})
                    attempts?.acted(key, !acted.has(key), Date.now())
                    acted.add(key)
                }
                if (element) bar.mark.show(() => element) // it may have just appeared
                let note = "" // under the step's row
                if (address) {
                    await act()
                    const opening = await send({type: "play-redirect", source, url: from})
                    if (opening?.moved) {
                        left = true
                        break
                    }
                    // Only the part after "#" changes: the same document goes on.
                    const inPage = to.includes("#") && to !== from && to.split("#")[0] === from.split("#")[0]
                    if (!opening?.ok || !await change(() => inPage && location.href === to)) {
                        if (stopped) break
                        await fail(t("onpage.cantOpen", {url: to}), i)
                        break
                    }
                } else if (action === "fill") {
                    await act()
                    fill(element, value)
                    console.log(`Auto Flow: ${label} filled`)
                } else {
                    // The page may have replaced the element meanwhile.
                    const find = () => element = findClickable(selector) || element
                    const why = await clicks.click(find, bar.pass, async () => { await untilResumed(); return !stopped }, act)
                    await untilResumed()
                    if (stopped && why) break
                    if (why === "unsure") note = t("onpage.clickUnsure")
                    else if (why) {
                        note = t("onpage.clickSimulated", {reason: t(`onpage.click_${why}`)})
                        await act()
                        find().click()
                    }
                    console.log(`Auto Flow: ${label} clicked${why && ` (${why})`}`)
                }
                bar.mark.fade()
                list.finish(i, "done", note, COLORS.wait)
                played++
                onStep?.(i + 1)
                // The flow continues on another page: the ones after it here don't run.
                if (flows[key]?.next && (!steps[i + 1] || flowKey(steps[i + 1]) !== key)) {
                    next = flows[key].next
                    for (let j = i + 1; j < steps.length; j++) list.finish(j, "left")
                    break
                }
            }
            if (!stopped && steps.length) flowEnded(flowKey(steps[at]))
            if (next && !stopped && !left && !failed && ending === null) {
                say(t("onpage.goingTo", {url: next}))
                if (await change(() => location.href !== from && urlMatches(location.href, next))) left = arrived = true
                else if (!stopped) await fail(t("onpage.wrongPage", {expected: next, opened: pageKey(location.href)}))
            }
            if (onStep && stoppedTexts.length && !stopped && !failed) failed = {end: "failed", step: at + 1, reason: stoppedTexts[0]}
        } finally {
            window.removeEventListener("pagehide", leave)
            clicks.close()
            list.stop()
            list.release()
            window.__autoFlowPlaying = false
            globalThis.autoFlowStop = null
            if (arrived) send({type: "play-arrived"})
            else if (!left) send({type: "play-ended"})
            // Stopped by the user, the side panel opened to fix a step, or a caller that gets the
            // result (onStep): the bar goes at once.
            if (stopped || left || ending === "" || onStep) bar.close()
            else if (ending) bar.done(ending)
            else if (manual) bar.done([t("onpage.played", {count: played}), ...stoppedTexts].join("\n"))
            else bar.done([...(played || !stoppedTexts.length ? [t("onpage.autoPlayed", {done: played, total: steps.length})] : []), ...stoppedTexts].join("\n"))
        }
        return left ? "left" : failed || (stopped ? "stopped" : ending !== null ? "fix" : "done")
    }

    // The one entry point: autorun.js and the side panel's Play button ({manual: true}, same isolated
    // world as executeScript) call this, since everything above is scoped to this block.
    // Last line of defense for locked flows: a fill value still encrypted ("enc:v2:…", see vault.js)
    // means the caller couldn't decrypt it, so that step's whole flow is dropped (all of it when a
    // step has no source) rather than typing ciphertext or running half a flow.
    globalThis.autoFlowRun = (steps, {manual = false, flows = {}, attempts, ...options} = {}) => {
        const flowOf = step => step.source ? step.source.url + "\n" + step.source.id : ""
        const locked = new Set(steps.filter(s => s.action === "fill" && /^enc:v[12]:/.test(String(s.value))).map(flowOf))
        if (locked.has("")) steps = []
        else steps = steps.filter(s => !locked.has(flowOf(s)))
        if (!manual && !steps.length && !options.next) return Promise.resolve("done")
        return run(steps, {...options, manual, flows, attempts: manual ? undefined : attempts})
    }
    globalThis.autoFlowRun.follows = true
}
