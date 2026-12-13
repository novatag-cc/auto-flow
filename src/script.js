// Replays a flow's steps one after another, in the order they are listed
// (src/autorun.js starts it on page load or URL change). Each step's delay counts from the previous
// action (the first one from page load); then it waits for its element and clicks or
// fills it. Wrapped in a block so the side panel's Play button can inject this file again on
// pages opened before the extension loaded, without redeclaring anything.
// Loaded after records-data.js (defaultSettings), overlay.js (the bar and step rows) and selector.js.
if (!globalThis.autoFlowRun) {
    const {bar: openBar, toast, clock, stepRow, textButton, t, reducedMotion, COLORS, LIST} = globalThis.autoFlowOverlay
    // A disabled element swallows click() without dispatching an event at all.
    // aria-busy means the page is already working on it.
    function isClickable(element) {
        return element.isConnected
            && !element.disabled
            && element.getAttribute("aria-disabled") !== "true"
            && element.getAttribute("aria-busy") !== "true"
    }

    // A selector must point at exactly one element: with several matches there is no
    // telling which one the user meant, so the step waits (and is skipped) instead.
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

    // A flow that ends up back on the same page (e.g. a form that reloads the
    // page after it is submitted) would otherwise run forever. Runs that did something are counted per tab
    // and origin in sessionStorage, which survives reloads; a run that finds nothing
    // to do means the flow is no longer on screen, so the count starts over.
    const RUNS_KEY = "__autoFlowRuns"

    // The steps of a manual run under the bar: 4 rows visible, sliding up as the run moves on,
    // each with its state and its delay: dimmed while pending, counting down to 0 while it runs,
    // the full delay again once it ends. Once the delay is over and the element still isn't
    // ready, the timer counts the wait up in amber and a line under the row says why, live.
    // A failed step keeps its timer where it stopped and shows its error under the row.
    function stepList(parent, steps) {
        const {visible: VISIBLE} = LIST
        // The list slides to the current step, unless the system asks for less motion.
        const slide = reducedMotion() ? "" : ".25s ease"
        const view = document.createElement("div")
        view.style.cssText = `overflow:hidden;transition:height ${slide};font:${LIST.font};color:${COLORS.list}`
        const track = document.createElement("div")
        track.style.cssText = `position:relative;transition:transform ${slide}`
        const MARK = {pending: "·", running: "▶", done: "✓", skipped: "✗", error: "!"}
        const COLOR = {pending: COLORS.pending, running: COLORS.text, done: COLORS.done, skipped: COLORS.wait, error: COLORS.error}
        const rows = steps.map(({action, selector}, i) => {
            // The line, then under it why it waits, or its error with the fix button (indented).
            const row = document.createElement("div")
            row.style.cssText = "display:flex;flex-direction:column;gap:4px"
            const {line, mark, time} = stepRow(t(action === "fill" ? "onpage.stepFill" : "onpage.stepClick", {n: i + 1, selector}), Number(steps[i].delay) || 0, "")
            time.style.opacity = ".5"
            const detail = document.createElement("div")
            detail.style.cssText = "display:none;padding-left:16px;max-width:500px;white-space:normal;" +
                "word-break:break-all;font:12px/1.4 system-ui,sans-serif"
            row.append(line, detail)
            track.append(row)
            return {row, line, mark, time, detail}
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
        let current = -1, released = false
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
            finish(i, state) {
                cancelAnimationFrame(frame)
                rows[i].time.textContent = clock(delayOf(i))
                reset(i)
                paint(i, state)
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

    // which: the Play that started a manual run ("all" or "<url>\n<flowId>"), reported to the
    // service worker so the side panel shows that tab locked until the run ends.
    // settings: the Settings page's values, handed in by the service worker (auto-run) or the side panel
    // (Play), since content scripts can't read chrome.storage.local (see service_worker.js).
    // onStep (a manual run whose caller waits for the result, autoFlowPlay in service_worker.js): told
    // how many steps ran after each one. A failed step then ends the run, which resolves with
    // {end: "failed", step, reason}, instead of waiting for "Open flow to fix".
    async function run(steps, maxAttempts, manual = false, which = "all", settings = {}, onStep = null) {
        // The Settings page's values over the defaults (defaultSettings in records-data.js, loaded
        // before this file); a site's own max attempts wins. A step whose element never shows up
        // is skipped after stepTimeout seconds.
        globalThis.autoFlowI18n.use(settings?.language) // the bar's language
        const defaults = defaultSettings()
        maxAttempts = maxAttempts || settings?.maxAttempts || defaults.maxAttempts
        const stepTimeout = (settings?.stepTimeout || defaults.stepTimeout) * 1000
        let counted = manual
        // Only a run started from Play shows the bar and can be stopped; every wait races the Stop.
        let stopped = false, stop
        const stopping = new Promise(resolve => { stop = resolve })
        const stopRun = () => { stopped = true; stop(null) }
        // Pause holds the run between steps and freezes the delay countdown; Resume goes on from there.
        let paused = false, pauseChanged = () => {}
        const nextPauseChange = () => new Promise(resolve => { pauseChanged = resolve })
        let at = 0 // the step the bar shows
        const show = () => bar.set(t(paused ? "onpage.paused" : "onpage.playing", {n: at + 1, total: steps.length}))
        const bar = !manual ? null : openBar("", stopRun, () => {
            paused = !paused
            bar.setPaused(paused)
            list.pause(paused)
            show()
            pauseChanged()
        })
        const list = manual ? stepList(bar.bar, steps) : null
        // Set when the run ends on "Open flow to fix": "" closes the bar at once, a text stays in it.
        let ending = null
        let failed = null // onStep's result for a failed step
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
        if (manual) {
            window.__autoFlowPlaying = true
            globalThis.autoFlowStop = stopRun // the side panel's Stop, same as the bar's
            chrome.runtime.sendMessage({type: "play-started", which}).catch(() => {})
        }
        try {
            for (const [i, {selector, delay, action, value, source}] of steps.entries()) {
                const label = `step ${i + 1}/${steps.length} (${selector})`
                if (manual) {
                    await untilResumed()
                    if (stopped) break
                    at = i
                    show()
                }
                list?.start(i)
                if (delay) await (manual ? wait(delay) : sleep(delay))
                if (stopped) break
                // Played by hand, an invalid selector fails at once: waiting can't fix it.
                const invalid = manual && count(selector) < 0
                let element = invalid ? null : findClickable(selector)
                if (!element && !invalid) {
                    list?.waiting(i, selector)
                    element = await Promise.race([waitFor(selector, stepTimeout), stopping])
                }
                if (manual) await untilResumed() // paused while looking for it: act only after Resume
                if (stopped) break
                // Played by hand, a step whose element isn't there stops the run where it is, with
                // the error under its row, until the user opens the flow to fix it or stops.
                // On page load it is skipped, as before.
                if (!element && manual) {
                    const message = whyMissing(selector)
                    if (onStep) {
                        failed = {end: "failed", step: i + 1, reason: message}
                        break
                    }
                    let fix
                    const fixing = new Promise(resolve => { fix = resolve })
                    list.fail(i, t("onpage.stepFailed", {n: i + 1, reason: message}), source && fix)
                    bar.set(t("onpage.pausedFailed", {n: i + 1, total: steps.length}))
                    bar.setPaused(true, true)
                    bar.setTip(t("onpage.failedTip", {n: i + 1}))
                    await Promise.race([fixing, stopping])
                    if (stopped) break
                    const index = source.index + 1
                    ending = await openFix(source, message) ? "" : t("onpage.clickIcon", {n: index})
                    break
                }
                if (!element) {
                    console.log(`Auto Flow: ${label} ${whyMissing(selector)}, skipping`)
                    list?.finish(i, "skipped")
                    continue
                }
                if (!counted) {
                    const runs = Number(sessionStorage.getItem(RUNS_KEY)) || 0
                    if (runs >= maxAttempts) {
                        console.warn(`Auto Flow: stopped after ${runs} attempts in this tab`)
                        toast(t("onpage.stoppedAfter", {count: runs}), 5000)
                        return
                    }
                    sessionStorage.setItem(RUNS_KEY, runs + 1)
                    counted = true
                }
                if (action === "fill") {
                    fill(element, value)
                    console.log(`Auto Flow: ${label} filled`)
                } else {
                    element.click()
                    console.log(`Auto Flow: ${label} clicked`)
                }
                list?.finish(i, "done")
                onStep?.(i + 1)
            }
            if (!counted) sessionStorage.removeItem(RUNS_KEY)
        } finally {
            if (manual) {
                list.stop()
                list.release()
                window.__autoFlowPlaying = false
                globalThis.autoFlowStop = null
                chrome.runtime.sendMessage({type: "play-ended"}).catch(() => {})
                // Stopped by the user, the side panel opened to fix a step, or a caller that gets the
                // result (onStep): the bar goes at once.
                if (stopped || ending === "" || onStep) bar.close()
                else if (ending) bar.done(ending)
                else bar.done(t("onpage.played", {count: steps.length}))
            }
        }
        return failed || (stopped ? "stopped" : ending !== null ? "fix" : "done")
    }

    // The one entry point: autorun.js and the side panel's Play button ({manual: true}, same isolated
    // world as executeScript) call this, since everything above is scoped to this block.
    // Last line of defense for locked flows: a fill value still encrypted ("enc:v2:…", see vault.js)
    // means the caller couldn't decrypt it, so that step's whole flow is dropped (all of it when a
    // step has no source) rather than typing ciphertext or running half a flow.
    globalThis.autoFlowRun = (steps, {manual = false, maxAttempts, which, settings, onStep} = {}) => {
        const flowOf = step => step.source ? step.source.url + "\n" + step.source.id : ""
        const locked = new Set(steps.filter(s => s.action === "fill" && /^enc:v[12]:/.test(String(s.value))).map(flowOf))
        if (locked.has("")) steps = []
        else steps = steps.filter(s => !locked.has(flowOf(s)))
        return run(steps, maxAttempts, manual, which, settings, onStep)
    }
}
