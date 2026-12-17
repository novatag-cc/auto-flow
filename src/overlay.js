// The on-page overlay shared by the player (script.js), the recorder and the picker: the toast,
// the bar with Stop / pause / close, icon buttons, the step rows' clock and markup, and one palette.
// Content script, and injected on demand before those files (the side panel's Play, Record and Target).
// Everything is built node by node: pages with Trusted Types reject innerHTML. Its texts come from
// i18n.js (loaded before it, with messages.js), in the language the caller set (autoFlowI18n.use).
// Set on globalThis rather than declared, like store.js: injecting this file again into a page that
// already has it must not redeclare anything. A tab opened before the extension reloaded can still
// hold an older script.js with its own globalThis.autoFlowBar; nothing here touches that name. An older
// copy of this file, without nameTag(), is replaced.
globalThis.autoFlowOverlay = globalThis.autoFlowOverlay?.nameTag ? globalThis.autoFlowOverlay : (() => {
    // Mantine's palette, the same colors as the extension's own pages.
    const COLORS = {
        bg: "#212529",      // gray.9: the toast, the bar and its tooltip
        text: "#fff",
        list: "#adb5bd",    // gray.5: the step list's text
        pending: "#868e96", // gray.6: steps still to run
        button: "#495057",  // gray.7: icon buttons
        stop: "#fa5252",    // red.6: Stop
        done: "#69db7c",    // green.4
        wait: "#ffa94d",    // orange.4: waiting for an element, or not played
        error: "#ff6b6b",   // red.5
        errorBg: "#c92a2a", // red.9: a failed step's box
        accent: "#228be6",  // blue.6: an element's outline
        accentBg: "rgba(34,139,230,.15)",
        focus: "#74c0fc",   // blue.3: the keyboard focus ring, visible on the dark bar
    }
    const FONT = "14px/1.4 system-ui,sans-serif"
    // A dark pill centered at the top of the page, above everything the page has.
    const PILL = `position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);background:${COLORS.bg};` +
        `color:${COLORS.text};font:${FONT};border-radius:6px;box-shadow:0 4px 12px rgba(0,0,0,.3)`
    // The step lists under the bar: 4 rows of 22px show at a time.
    const LIST = {row: 22, visible: 4, font: "12px/22px ui-monospace,SFMono-Regular,Menlo,monospace"}

    /** Whether the system asks for less motion: the step list then jumps instead of sliding. */
    const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches

    const t = (key, params) => globalThis.autoFlowI18n.t(key, params)
    // The language's direction and code on the overlay's own root elements, never on the page's.
    function localize(el) {
        el.dir = globalThis.autoFlowI18n.dir()
        el.lang = globalThis.autoFlowI18n.lang
        el.dataset.autoFlow = "" // the steps' selectors never match what is inside (selector.js)
        return el
    }

    /** mm:ss.mmm, e.g. 01:02.813 */
    function clock(ms) {
        ms = Math.max(0, Math.round(ms))
        const pad = (n, w) => String(n).padStart(w, "0")
        return `${pad(Math.floor(ms / 60000), 2)}:${pad(Math.floor(ms / 1000) % 60, 2)}.${pad(ms % 1000, 3)}`
    }

    // The last bar whose run is over, still showing its text: whatever shows next at the top of the page takes its place.
    let finished = null

    /** A message in a pill at the top of the page; gone after ms, or kept until the caller removes it.
     * Long words (a selector) break anywhere rather than overflow; the rest wraps between words. */
    function toast(text, ms) {
        finished?.close()
        const el = localize(document.createElement("div"))
        el.style.cssText = PILL + ";padding:8px 14px;max-width:90vw;overflow-wrap:anywhere"
        el.setAttribute("role", "status") // read by screen readers when it shows or changes
        el.textContent = text
        document.documentElement.append(el)
        if (ms) setTimeout(() => el.remove(), ms)
        return el
    }

    const ICONS = {
        pause: {fill: "currentColor", d: ["M6 5h4v14h-4z", "M14 5h4v14h-4z"]},
        play: {fill: "currentColor", d: ["M7 4v16l13-8z"]},
        close: {fill: "none", stroke: "currentColor", "stroke-width": 2.5, "stroke-linecap": "round", d: ["M18 6L6 18M6 6l12 12"]},
    }
    /** A 16px icon: pause, play or close. */
    function svgIcon(name) {
        const NS = "http://www.w3.org/2000/svg"
        const {d, ...attrs} = ICONS[name]
        const svg = document.createElementNS(NS, "svg")
        for (const [k, v] of Object.entries({width: 16, height: 16, viewBox: "0 0 24 24", ...attrs})) svg.setAttribute(k, v)
        for (const path of d) {
            const el = document.createElementNS(NS, "path")
            el.setAttribute("d", path)
            svg.append(el)
        }
        return svg
    }

    // "all:unset" drops the browser's focus outline too, and the page's CSP may refuse a <style>
    // element, so the ring is set on the button itself while it has keyboard focus.
    function focusRing(button) {
        button.style.outlineOffset = "2px"
        button.addEventListener("focus", () => {
            if (button.matches(":focus-visible")) button.style.outline = `2px solid ${COLORS.focus}`
        })
        button.addEventListener("blur", () => { button.style.outline = "" })
        return button
    }

    /** A text button; css: its colors, padding and font. Clicks don't reach the page. */
    function textButton(text, css, onClick, once = false) {
        const button = document.createElement("button")
        button.textContent = text
        button.style.cssText = "all:unset;cursor:pointer;border-radius:4px;font-weight:600;" + css
        button.addEventListener("click", e => { e.stopPropagation(); onClick() }, {once})
        return focusRing(button)
    }

    /** A 28px square button with an icon (svgIcon) and its label as tooltip and accessible name. */
    function iconButton(name, label, onClick) {
        const button = document.createElement("button")
        button.style.cssText = `all:unset;cursor:pointer;background:${COLORS.button};color:${COLORS.text};width:28px;height:28px;` +
            "border-radius:4px;display:flex;align-items:center;justify-content:center"
        setIcon(button, name, label)
        button.addEventListener("click", e => { e.stopPropagation(); onClick() })
        return focusRing(button)
    }
    function setIcon(button, name, label) {
        button.replaceChildren(svgIcon(name))
        button.title = label
        button.setAttribute("aria-label", label)
    }

    /** A step's line ("1. Click #go") as nodes, the selector in bold wherever the language puts it. */
    function stepText(action, n, selector) {
        const key = action === "fill" ? "onpage.stepFill" : action === "redirect" ? "onpage.stepRedirect" : "onpage.stepClick"
        const [before, after = ""] = t(key, {n}).split("{selector}")
        const bold = document.createElement("b")
        bold.dir = "ltr" // a selector reads left to right in Arabic too
        bold.textContent = selector
        return [before, bold, after]
    }

    /** One step row of a list: [mark] text (or its nodes), then its delay (clock). mark: omitted when undefined. */
    function stepRow(text, ms, mark) {
        const line = document.createElement("div")
        line.style.cssText = `display:flex;gap:8px;height:${LIST.row}px;white-space:nowrap`
        const markEl = mark === undefined ? null : document.createElement("span")
        if (markEl) markEl.textContent = mark
        const textEl = document.createElement("span")
        textEl.style.cssText = "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;max-width:420px"
        textEl.append(...[text].flat())
        const time = document.createElement("span")
        time.style.cssText = "min-width:64px;text-align:end"
        time.textContent = clock(ms)
        line.append(...(markEl ? [markEl] : []), textEl, time)
        return {line, mark: markEl, text: textEl, time}
    }

    /** The small label Target shows beside an element's outline. to(el, text) puts it above el, or below or over it
     * when there is no room, always inside the window; null takes it off the page. */
    function nameTag() {
        const tag = localize(document.createElement("div"))
        tag.style.cssText = `position:fixed;z-index:2147483646;pointer-events:none;background:${COLORS.bg};color:${COLORS.text};` +
            "font:12px/1.4 system-ui,sans-serif;padding:2px 6px;border-radius:4px;box-sizing:border-box;max-width:min(480px,100vw);" +
            "white-space:nowrap;overflow:hidden;text-overflow:ellipsis"
        return {to(el, text) {
            const r = el?.isConnected ? el.getBoundingClientRect() : null
            if (!r || !r.width && !r.height) return tag.remove()
            tag.textContent = text
            if (!tag.isConnected) document.documentElement.append(tag)
            const {offsetWidth: width, offsetHeight: height} = tag
            const top = r.top >= height + 4 ? r.top - height - 4 : r.bottom + 4 + height <= innerHeight ? r.bottom + 4 : r.top + 4
            tag.style.top = `${Math.max(0, Math.min(top, innerHeight - height))}px`
            tag.style.left = `${Math.max(0, Math.min(r.left, innerWidth - width))}px`
        }}
    }

    /** The blue outline drawn over an element: the picker's, the one of a step under the mouse in the side
     * panel, and the playing step's. to(el) moves it there, over the shield and under the bar; null, or an
     * element out of the page or with no size, takes it off the page. */
    function outline() {
        const box = document.createElement("div")
        box.dataset.autoFlow = ""
        box.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;" +
            `border:2px solid ${COLORS.accent};background:${COLORS.accentBg};border-radius:3px`
        let last = ""
        return {box, to(el) {
            const r = el?.isConnected ? el.getBoundingClientRect() : null
            if (!r || !r.width && !r.height) return box.remove()
            if (!box.isConnected) document.documentElement.append(box)
            const at = [r.top, r.left, r.width, r.height].map(n => n + "px")
            if (at.join() === last) return // called every frame: no style change for the page to notice
            last = at.join();
            [box.style.top, box.style.left, box.style.width, box.style.height] = at
        }}
    }

    /** Scrolls to an element that is out of view or under the popup (the top right of the page, roughly). */
    function scrollToView(el, popupWidth = 0, popupHeight = 0) {
        const r = el.getBoundingClientRect()
        const covered = r.right > innerWidth - popupWidth && r.top < popupHeight
        if (covered || r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth)
            el.scrollIntoView({block: popupWidth ? "end" : "center", inline: "nearest", behavior: "instant"})
    }

    // Whether a click at this point lands on el or inside it: down into open shadow roots, then up the page as rendered.
    function hits(el, x, y) {
        let hit = document.elementFromPoint(x, y)
        while (hit?.shadowRoot) {
            const inner = hit.shadowRoot.elementFromPoint(x, y)
            if (inner?.getRootNode() !== hit.shadowRoot) break
            hit = inner
        }
        for (let node = hit; node; node = node.assignedSlot || node.parentNode || node.host) if (node === el) return true
        return false
    }
    /** A visible point of el that a click there really reaches, in viewport pixels like clientX/clientY; null when
     * it has no size, is out of view or something covers it. */
    function pointIn(el) {
        const {offsetLeft, offsetTop, width, height} = visualViewport
        for (const r of el.getClientRects()) {
            const left = Math.max(r.left, offsetLeft), right = Math.min(r.right, offsetLeft + width)
            const top = Math.max(r.top, offsetTop), bottom = Math.min(r.bottom, offsetTop + height)
            if (right - left < 1 || bottom - top < 1) continue
            for (const [h, v] of [[.5, .5], [.25, .5], [.75, .5], [.5, .25], [.5, .75]]) {
                const x = left + (right - left) * h, y = top + (bottom - top) * v
                if (hits(el, x, y)) return {x, y}
            }
        }
        return null
    }

    const FADE = 400 // how long a step stays outlined after its action
    /** The playing step's outline (bar().mark), following its element. One box: a step's outline stays until
     * it fades or the next step's element shows up.
     * show(find): outline what find returns, looked for until it is there, scrolling to it when it is out of view.
     * fade: the step ran. clear: its flow is at its limit. close: the bar is gone; nothing shows again.
     * hover(find, scroll): outline what find returns in its place, until hover(null); the step goes on underneath. */
    function marker() {
        const {box, to} = outline()
        const over = outline()
        let hovered = null, overEl = null, overLooked = 0
        let el = null, find = null, looked = 0, frame = 0, timer = 0, closed = false
        function tick() {
            cancelAnimationFrame(frame)
            const now = performance.now()
            if (find && now - looked >= 100 && !(el?.isConnected && !timer)) {
                looked = now
                const found = find()
                if (found) {
                    clearTimeout(timer)
                    timer = 0
                    box.style.transition = "none"
                    box.style.opacity = "1"
                    el = found
                    scrollToView(el)
                }
            }
            if (hovered && now - overLooked >= 100) {
                overLooked = now
                overEl = hovered()
            }
            over.to(overEl)
            to(over.box.isConnected ? null : el)
            if (find || el || hovered) frame = requestAnimationFrame(tick)
        }
        function clear() {
            clearTimeout(timer)
            timer = 0
            el = find = null
            tick()
        }
        return {
            show(next) {
                if (closed) return
                if (el && !timer) this.fade()
                find = next
                looked = -Infinity
                tick()
            },
            fade() {
                find = null
                if (!el || timer) return
                if (!reducedMotion()) box.style.transition = `opacity ${FADE / 2}ms ease ${FADE / 2}ms`
                box.style.opacity = reducedMotion() ? "1" : "0"
                timer = setTimeout(() => {
                    timer = 0
                    el = null
                    tick()
                }, FADE)
            },
            clear,
            hover(next, scroll) {
                if (closed) return
                hovered = next
                overEl = null
                overLooked = -Infinity
                const found = scroll && next?.()
                if (found) scrollToView(found)
                tick()
            },
            close() {
                closed = true
                hovered = overEl = null
                clear()
            },
        }
    }

    const CLICKS = ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "contextmenu"]
    // A bar at the top of the page with a status text and a Stop button; Esc stops too. The player
    // and the recorder use it. Returns {bar, mark, hover, set(text), setTip, setPaused, pass, close(), done(text)}: mark is
    // the running step's outline (marker); done drops the buttons and leaves the bar with its text and a close button.
    // onPause (optional, the player only) adds an icon button right of Stop: pause, and play to resume.
    function bar(text, onStop, onPause) {
        finished?.close()
        const box = localize(document.createElement("div"))
        box.style.cssText = PILL + ";display:flex;flex-direction:column;gap:8px;padding:8px;padding-inline-start:14px"
        // The text on the left, the buttons pushed to the right.
        const top = document.createElement("div")
        top.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px"
        const label = document.createElement("span")
        label.style.cssText = "white-space:pre-line;overflow-wrap:anywhere"
        label.setAttribute("role", "status") // the run's progress, read by screen readers as it changes
        const actions = document.createElement("div")
        actions.style.cssText = "display:flex;align-items:center;gap:12px"
        const stopButton = textButton(t("onpage.stop"), `background:${COLORS.stop};color:${COLORS.text};padding:4px 12px`, () => onStop())
        actions.append(stopButton)
        top.append(label, actions)
        let pauseButton = null
        let idle = false // paused or over: scrolling the page can't move a click's target
        let tip = null // the shield's tooltip
        const setTip = t => { if (tip) tip.textContent = t }
        // locked: shown paused but not clickable (a failed step waits for "Open flow to fix" or Stop).
        function setPaused(paused, locked = false) {
            idle = paused
            if (!pauseButton) return
            pauseButton.disabled = locked
            pauseButton.style.opacity = locked ? ".5" : "1"
            pauseButton.style.cursor = locked ? "default" : "pointer"
            setIcon(pauseButton, paused ? "play" : "pause", t(paused ? "onpage.resume" : "onpage.pause"))
            setTip(t(paused ? "onpage.tipPaused" : "onpage.tipPlaying"))
        }
        if (onPause) {
            pauseButton = iconButton("pause", t("onpage.pause"), onPause)
            actions.append(pauseButton)
        }
        box.append(top)
        // While a flow plays (the player passes onPause; the recorder doesn't, it needs the page),
        // a full-page layer under the bar keeps the user's clicks off the page. The steps' own
        // clicks go through it (pass).
        const shield = onPause && document.createElement("div")
        if (shield) {
            shield.style.cssText = "position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.15);cursor:not-allowed"
            for (const type of CLICKS) {
                shield.addEventListener(type, e => { e.preventDefault(); e.stopPropagation() }, {passive: false})
            }
            // Says why the page doesn't respond: a dark tip that follows the mouse while it is
            // over the layer (a title would show late and in the browser's own style).
            tip = localize(document.createElement("div"))
            tip.style.cssText = `position:fixed;display:none;pointer-events:none;max-width:320px;background:${COLORS.bg};color:${COLORS.text};` +
                "font:12px/1.4 system-ui,sans-serif;padding:6px 10px;border-radius:4px;box-shadow:0 4px 12px rgba(0,0,0,.3)"
            shield.append(tip)
            shield.addEventListener("mousemove", e => {
                tip.style.display = "block"
                // 14px right of and below the cursor, flipped to the other side near the window's edges.
                const x = e.clientX + 14 + tip.offsetWidth > innerWidth ? e.clientX - 14 - tip.offsetWidth : e.clientX + 14
                const y = e.clientY + 18 + tip.offsetHeight > innerHeight ? e.clientY - 10 - tip.offsetHeight : e.clientY + 18
                tip.style.left = `${Math.max(0, x)}px`
                tip.style.top = `${Math.max(0, y)}px`
            })
            shield.addEventListener("mouseleave", () => { tip.style.display = "none" })
            document.documentElement.append(shield)
        }
        setPaused(false)
        document.documentElement.append(box)
        label.textContent = text
        const onKey = e => {
            if (e.key !== "Escape") return
            e.preventDefault()
            e.stopImmediatePropagation()
            onStop()
        }
        // (onStop is swapped for "close" once the run is done.)
        window.addEventListener("keydown", onKey, true)
        const mark = marker()
        let others = null // while a step's click passes: keeps every other one off the page
        const handle = {
            bar: box,
            mark,
            // Outlines what find returns while its row is under the mouse; null: no more.
            hover: find => mark.hover(find, idle),
            set: t => { label.textContent = t },
            setTip,
            setPaused,
            // Lets a step's real click through the layer and the bar, until pass(null). own(event): whether a mouse
            // event is that click's; where the layer keeps the user off the page, any other is still stopped.
            pass(own) {
                box.style.pointerEvents = own ? "none" : ""
                if (!shield) return
                shield.style.pointerEvents = own ? "none" : ""
                for (const type of CLICKS) if (others) window.removeEventListener(type, others, true)
                others = own && (e => {
                    if (!e.isTrusted || own(e)) return
                    e.preventDefault()
                    e.stopImmediatePropagation()
                })
                for (const type of CLICKS) if (others) window.addEventListener(type, others, {capture: true, passive: false})
            },
            close() {
                window.removeEventListener("keydown", onKey, true)
                mark.close()
                shield?.remove()
                box.remove()
            },
            // The run is over: the page is free again and the bar stays with its final text until
            // the user closes it with X (or Esc), or another one opens.
            done(text) {
                finished = handle
                idle = true
                mark.fade()
                shield?.remove()
                stopButton.remove()
                pauseButton?.remove()
                label.textContent = text
                const remove = () => {
                    window.removeEventListener("keydown", onKey, true)
                    mark.close()
                    box.remove()
                }
                onStop = remove // Esc closes it too
                actions.append(iconButton("close", t("onpage.close"), remove))
            },
        }
        return handle
    }

    return {COLORS, LIST, reducedMotion, t, clock, toast, svgIcon, iconButton, textButton, stepText, stepRow, outline, nameTag, scrollToView, pointIn, marker, bar}
})()
