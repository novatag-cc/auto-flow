// Which element Target and Record save for the one under the mouse (controlFor in src/selector.js), and the name
// Target shows for it, loaded in vm over a small fake of the page. Usage: node --test test/selector.test.mjs
import {test} from "node:test"
import fs from "node:fs"
import vm from "node:vm"
import assert from "node:assert/strict"

const styles = new Map()
const body = {}
const ctx = vm.createContext({
    Element: class {}, ShadowRoot: class {}, document: {body, documentElement: {}},
    getComputedStyle: el => ({display: "block", visibility: "visible", cursor: "auto", ...styles.get(el)}),
})
vm.runInContext(fs.readFileSync(new URL("../src/selector.js", import.meta.url), "utf8"), ctx)
const {controlFor, nameOf} = ctx.autoFlowSelector

// el("div", {options}, ...children): a string child is text. rect: [left, top, right, bottom]; the cursor is inherited.
function el(localName, {rect = [0, 0, 100, 40], cursor, visibility = "visible", shadow, attrs = {}, ...props} = {}, ...children) {
    const node = {
        nodeType: 1, localName, parentElement: null, assignedSlot: null, ...props,
        childNodes: children.map(c => typeof c === "string" ? {nodeType: 3, data: c} : c),
        getAttribute: name => attrs[name] ?? null,
        getBoundingClientRect: () => ({left: rect[0], top: rect[1], right: rect[2], bottom: rect[3]}),
        getClientRects: () => rect[2] > rect[0] ? [rect] : [],
        assignedNodes: () => node.assigned || [],
        matches: list => list.split(", ").some(s => {
            const [, tag, name, value] = s.match(/^(\w*)(?:\[([\w-]+)(?:=(\w+))?\])?$/)
            return (!tag || tag === localName) && (!name || name in attrs && (value === undefined || attrs[name] === value))
        }),
    }
    for (const child of node.childNodes) if (child.nodeType === 1) child.parentElement = node
    if (shadow) {
        node.shadowRoot = {host: node, childNodes: shadow}
        for (const child of shadow) child.parentNode = node.shadowRoot
    }
    styles.set(node, {visibility, get cursor() {
        const parent = node.assignedSlot || node.parentElement || node.parentNode?.host
        return cursor || parent && styles.get(parent)?.cursor || "auto"
    }})
    return node
}
const inner = [8, 8, 92, 32] // 8px in from the default rect
function check(under, want, found = true, action = "click", path) {
    const got = controlFor(under, action, path)
    assert.ok(got.el === want, `got ${got.el.localName}, not ${want.localName}`)
    assert.equal(got.found, found)
}

test("the nearest control around the mouse, across slots and shadow roots", () => {
    const span = el("span"), button = el("button", {}, span)
    el("a", {}, button)
    check(span, button)
    const item = el("span"), menuitem = el("div", {attrs: {role: "menuitem"}}, item)
    check(item, menuitem)
    const icon = el("span"), outer = el("button", {}, el("x-icon", {shadow: [icon]}))
    check(icon, outer)
    const label = el("span"), slot = el("slot", {assigned: [label]}), own = el("button", {}, slot)
    el("x-button", {shadow: [own]}, label)
    label.assignedSlot = slot
    check(label, own)
})

test("a wrapper gives its only visible control, in the page or in its shadow root", () => {
    const button = el("button", {rect: inner}, el("a", {rect: inner}))
    check(el("cds-button", {}, el("div", {}, button), el("button", {rect: [0, 0, 0, 0]}), el("button", {visibility: "hidden"})), button)
    const hidden = el("button", {rect: inner})
    check(el("x-button", {shadow: [hidden]}), hidden)
    const input = el("input", {rect: inner})
    check(el("div", {}, input), input, true, "fill")
})

test("several controls, a far one or a region of the page: the element itself", () => {
    const two = el("div", {}, el("button", {rect: inner}), el("button", {rect: inner}))
    check(two, two, false)
    const row = el("div", {rect: [0, 0, 800, 40]}, el("button", {rect: inner}))
    check(row, row, false)
    const region = el("div", {}, el("button", {rect: inner}), ...Array.from({length: 250}, () => el("i")))
    check(region, region, false)
})

test("with no control, the outermost element with the hand cursor, unless the whole page has it", () => {
    const span = el("span"), card = el("div", {cursor: "pointer"}, el("div", {}, span))
    el("main", {}, card)
    check(span, card)
    check(span, span, false, "fill")
    const text = el("p")
    el("main", {}, text)
    check(text, text, false)
    const any = el("p")
    Object.assign(body, el("body", {cursor: "pointer"}))
    styles.set(body, {cursor: "pointer"})
    any.parentElement = body
    check(any, any, false)
})

test("Record doesn't take a control inside that the click didn't go through", () => {
    const wrapper = el("cds-button", {}, el("button", {rect: inner}))
    check(wrapper, wrapper, false, "click", [wrapper, body])
})

test("the name: the label or the text, cut, and never what a field or an editor holds", () => {
    assert.equal(nameOf(el("button", {}, el("svg"), " Authorize\n", el("b", {}, "now"))), 'button "Authorize now"')
    assert.equal(nameOf(el("button", {attrs: {"aria-label": "Close"}}, "x")), 'button "Close"')
    assert.equal(nameOf(el("button", {shadow: [el("span", {}, "Go")]})), 'button "Go"')
    assert.equal(nameOf(el("div")), "div")
    assert.equal(nameOf(el("p", {}, "a".repeat(60))), `p "${"a".repeat(40)}…"`)
    const secret = {value: "SECRET"}
    assert.equal(nameOf(el("input", {...secret, attrs: {value: "SECRET", placeholder: "Email"}})), 'input "Email"')
    assert.equal(nameOf(el("textarea", secret, "SECRET")), "textarea")
    assert.equal(nameOf(el("div", {isContentEditable: true}, "SECRET")), "div")
    const label = el("label", {}, "Name", el("textarea", secret, "SECRET"), el("div", {isContentEditable: true}, "SECRET"))
    assert.equal(nameOf(label), 'label "Name"')
    assert.equal(nameOf(el("input", {labels: [label]})), 'input "Name"')
})
