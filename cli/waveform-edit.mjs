/* waveform-cli-b2b0904cffcd6acf9a4d */
import { mkdir as e, open as t, readFile as n, realpath as r, rename as i, stat as a, unlink as o, writeFile as s } from "node:fs/promises";
import { randomUUID as c } from "node:crypto";
import { dirname as l, resolve as u } from "node:path";
import { pathToFileURL as d } from "node:url";
import { parseArgs as f } from "node:util";
// src/lib/waveform/model.js
var p = "blockflow-waveform";
function m(e, t) {
	throw Object.assign(/* @__PURE__ */ Error(`${e}: ${t}`), { path: e });
}
function h(e, t, n) {
	(!e || typeof e != "object" || Array.isArray(e)) && m(n, "expected an object");
	for (let r of Object.keys(e)) t.includes(r) || m(`${n}.${r}`, "unknown field");
}
function g(e, t, n = 0) {
	return (!Number.isSafeInteger(e) || e < n) && m(t, `expected an integer tick >= ${n}`), e;
}
function _(e, t, n) {
	return e === void 0 && n !== void 0 ? n : (typeof e != "string" && m(t, "expected text"), /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/u.test(e) && m(t, "text contains invalid XML characters"), e);
}
function v(e, t) {
	return typeof e == "string" && /^[A-Za-z_][\w.-]*$/.test(e) || m(t, "expected an identifier"), e;
}
function y(e, t) {
	return Array.isArray(e) || m(t, "expected a list"), e;
}
function b(e, t, n) {
	return t === 1 ? [
		0,
		1,
		"x",
		"z"
	].includes(e) || m(n, "expected 0, 1, x or z") : typeof e == "number" ? (!Number.isSafeInteger(e) || e < 0 || BigInt(e) >= 1n << BigInt(t)) && m(n, "value exceeds bus width or safe integer range") : typeof e != "string" || !e.length ? m(n, "expected bus text or a nonnegative integer") : e.length > 4096 ? m(n, "bus text exceeds 4096 characters") : /^b[01xz]+$/i.test(e) && e.length - 1 > t ? m(n, "vector exceeds bus width") : /^(?:\d+|0x[\da-f]+|0b[01]+)$/i.test(e) && BigInt(e) >= 1n << BigInt(t) && m(n, "numeric text exceeds bus width"), typeof e == "string" && _(e, n), e;
}
function x(e) {
	h(e, [
		"format",
		"version",
		"title",
		"timescale",
		"grid",
		"length",
		"signals",
		"links",
		"markers",
		"views"
	], "waveform"), e.format !== "blockflow-waveform" && m("format", `expected ${p}`), e.version !== 1 && m("version", "expected 1");
	let t = {
		format: p,
		version: 1,
		title: _(e.title, "title", "Waveform"),
		timescale: _(e.timescale, "timescale"),
		length: g(e.length, "length", 1),
		signals: []
	};
	if (t.timescale.trim() || m("timescale", "must not be empty"), e.grid !== void 0 && (h(e.grid, [
		"ticksPerBit",
		"offset",
		"label"
	], "grid"), t.grid = {
		ticksPerBit: g(e.grid.ticksPerBit, "grid.ticksPerBit", 1),
		offset: g(e.grid.offset ?? 0, "grid.offset")
	}, e.grid.label !== void 0)) {
		let n = _(e.grid.label, "grid.label");
		(!n.trim() || Array.from(n).length > 32 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(n)) && m("grid.label", "expected nonblank single-line text of 1..32 characters"), t.grid.label = n;
	}
	let n = /* @__PURE__ */ new Set(), r = /* @__PURE__ */ new Set();
	t.signals = y(e.signals, "signals").map((e, t) => {
		let i = `signals[${t}]`;
		h(e, [
			"id",
			"label",
			"description",
			"width",
			"scope",
			"port",
			"changes",
			"style"
		], i);
		let a = v(e.id, `${i}.id`);
		n.has(a) && m(`${i}.id`, "duplicate signal id"), n.add(a);
		let o = g(e.width, `${i}.width`, 1);
		o > 4096 && m(`${i}.width`, "maximum width is 4096");
		let s = {
			id: a,
			label: _(e.label, `${i}.label`, a),
			width: o
		};
		e.description !== void 0 && (s.description = _(e.description, `${i}.description`)), e.scope !== void 0 && (s.scope = _(e.scope, `${i}.scope`)), e.port !== void 0 && (s.port = _(e.port, `${i}.port`), /^[A-Za-z_]\w*\.[A-Za-z_]\w*$/.test(s.port) || m(`${i}.port`, "expected Module.port")), e.style !== void 0 && (h(e.style, ["color"], `${i}.style`), typeof e.style.color == "string" && /^#[\da-f]{6}$/i.test(e.style.color) || m(`${i}.style.color`, "expected #RRGGBB"), s.style = { color: e.style.color });
		let c = -1;
		return s.changes = y(e.changes, `${i}.changes`).map((t, n) => {
			let a = `${i}.changes[${n}]`;
			(!Array.isArray(t) || t.length < 2 || t.length > 3) && m(a, "expected [t, value, edgeId?]");
			let s = g(t[0], a);
			s <= c && m(a, "time must increase"), n === 0 && s !== 0 && m(a, "first change must start at 0"), c = s;
			let l = [s, b(t[1], o, a)];
			if (n && l[1] === e.changes[n - 1][1] && m(a, "value must change"), t.length === 3) {
				let e = v(t[2], a);
				r.has(e) && m(a, "duplicate edge id"), r.add(e), l.push(e);
			}
			return l;
		}), s.changes.length || m(`${i}.changes`, "initial value at 0 is required"), s;
	}), e.links !== void 0 && (t.links = y(e.links, "links").map((e, t) => {
		let n = `links[${t}]`;
		h(e, [
			"from",
			"to",
			"label",
			"description",
			"delay",
			"locked"
		], n);
		let r = {
			from: v(e.from, `${n}.from`),
			to: v(e.to, `${n}.to`)
		};
		return e.label !== void 0 && (r.label = _(e.label, `${n}.label`)), e.description !== void 0 && (r.description = _(e.description, `${n}.description`)), e.delay !== void 0 && (r.delay = g(e.delay, `${n}.delay`)), e.locked !== void 0 && (typeof e.locked != "boolean" && m(`${n}.locked`, "expected a boolean"), r.locked = e.locked), r;
	}));
	let i = /* @__PURE__ */ new Set();
	e.markers !== void 0 && (t.markers = y(e.markers, "markers").map((e, t) => {
		let n = `markers[${t}]`;
		h(e, [
			"id",
			"t",
			"from",
			"to",
			"label",
			"description"
		], n);
		let r = v(e.id, `${n}.id`);
		i.has(r) && m(`${n}.id`, "duplicate marker id"), i.add(r);
		let a = { id: r };
		return e.t === void 0 ? (a.from = g(e.from, `${n}.from`), a.to = g(e.to, `${n}.to`), a.to <= a.from && m(n, "span to must exceed from")) : ((e.from !== void 0 || e.to !== void 0) && m(n, "choose t or from/to"), a.t = g(e.t, `${n}.t`)), e.description !== void 0 && (a.description = _(e.description, `${n}.description`)), e.label !== void 0 && (a.label = _(e.label, `${n}.label`)), a;
	})), e.views !== void 0 && (t.views = S(e.views));
	let a = C(t);
	for (let [e, n] of (t.links ?? []).entries()) for (let t of ["from", "to"]) {
		let r = a.get(n[t]);
		r && !r.transition && m(`links[${e}].${t}`, "must reference a value-changing edge after time 0");
	}
	return t;
}
function S(e) {
	let t = /* @__PURE__ */ new Set();
	return y(e, "views").map((e, n) => {
		let r = `views[${n}]`;
		h(e, [
			"id",
			"label",
			"description",
			"windows"
		], r);
		let i = v(e.id, r + ".id");
		t.has(i) && m(r + ".id", "duplicate view id"), t.add(i);
		let a = { id: i };
		for (let t of ["label", "description"]) e[t] !== void 0 && (a[t] = _(e[t], r + "." + t));
		let o = /* @__PURE__ */ new Set();
		return a.windows = y(e.windows, r + ".windows").map((e, t) => {
			let n = `${r}.windows[${t}]`;
			h(e, [
				"id",
				"from",
				"to",
				"label",
				"description",
				"hide"
			], n);
			let i = v(e.id, n + ".id");
			o.has(i) && m(n + ".id", "duplicate window id"), o.add(i);
			let a = { id: i };
			for (let t of ["from", "to"]) Number.isSafeInteger(e[t]) || m(n + "." + t, "expected a safe integer tick"), a[t] = e[t];
			for (let t of ["label", "description"]) e[t] !== void 0 && (a[t] = _(e[t], n + "." + t));
			if (e.hide !== void 0) {
				let t = /* @__PURE__ */ new Set();
				a.hide = y(e.hide, n + ".hide").map((e, r) => {
					let i = v(e, `${n}.hide[${r}]`);
					return t.has(i) && m(`${n}.hide[${r}]`, "duplicate hidden signal id"), t.add(i), i;
				});
			}
			return a;
		}), a.windows.length || m(r + ".windows", "expected at least one window"), a;
	});
}
function C(e) {
	let t = /* @__PURE__ */ new Map();
	return e.signals.forEach((e, n) => e.changes.forEach((r, i) => {
		r[2] !== void 0 && t.set(r[2], {
			signal: e,
			change: r,
			si: n,
			ci: i,
			transition: i > 0 && r[1] !== e.changes[i - 1][1]
		});
	})), t;
}
function w(e) {
	let t = x(e), n = C(t), r = [];
	function i(e, t, n) {
		r.push({
			path: e,
			code: t,
			message: n
		});
	}
	t.signals.forEach((e, n) => e.changes.forEach((e, r) => {
		e[0] > t.length && i(`signals[${n}].changes[${r}]`, "BEYOND_LENGTH", "change exceeds length");
	})), (t.links ?? []).forEach((e, t) => {
		for (let r of ["from", "to"]) n.has(e[r]) || i(`links[${t}].${r}`, "MISSING_EDGE", `missing edge ${e[r]}`);
		n.has(e.from) && n.has(e.to) && e.delay !== void 0 && n.get(e.to).change[0] - n.get(e.from).change[0] !== e.delay && i(`links[${t}].delay`, "DELAY_MISMATCH", "stored edge distance disagrees with delay");
	}), (t.markers ?? []).forEach((e, n) => {
		(e.t ?? e.to) > t.length && i(`markers[${n}]`, "BEYOND_LENGTH", "marker exceeds length");
	});
	let a = new Set(t.signals.map((e) => e.id));
	return (t.views ?? []).forEach((e, n) => e.windows.forEach((e, r) => {
		let o = `views[${n}].windows[${r}]`;
		(e.from < 0 || e.to > t.length || e.from >= e.to) && i(o, "WINDOW_RANGE", "expected 0 <= from < to <= length"), (e.hide ?? []).forEach((e, t) => {
			a.has(e) || i(`${o}.hide[${t}]`, "MISSING_SIGNAL", `missing signal ${e}`);
		}), t.signals.every((t) => e.hide?.includes(t.id)) && i(o, "EMPTY_WINDOW", "window has no visible signals");
	})), r;
}
function T(e) {
	return x(e), { ok: !0 };
}
function E(e, t, n = "tick") {
	Number.isFinite(t) || m("time", "expected a finite coordinate");
	let r = g(e?.length, "length", 1), i = Math.max(0, Math.min(r, t));
	if (n === "tick") return Math.round(i);
	n !== "bit" && m("level", "expected tick or bit");
	let a = g(e.grid?.ticksPerBit, "grid.ticksPerBit", 1), o = g(e.grid?.offset ?? 0, "grid.offset");
	return o > r && m("grid.offset", "no bit boundary within length"), o + Math.max(0, Math.min(Math.floor((r - o) / a), Math.round((i - o) / a))) * a;
}
// src/lib/blockchart/edit-diff.js
var D = (e) => typeof e == "object" && !!e && !Array.isArray(e);
function O(e, t) {
	if (e === t) return !0;
	if (Array.isArray(e)) return Array.isArray(t) && e.length === t.length && e.every((e, n) => O(e, t[n]));
	if (!D(e) || !D(t)) return !1;
	let n = Object.keys(e);
	return n.length === Object.keys(t).length && n.every((n) => Object.hasOwn(t, n) && O(e[n], t[n]));
}
function k(e, t) {
	let n = [];
	function r(e, t, i, a) {
		if (e !== t) {
			if (Array.isArray(e) && Array.isArray(t)) {
				if (e.length === t.length) {
					e.forEach((e, n) => r(e, t[n], i + "/" + n, a));
					return;
				}
				let o = 0, s = e.length, c = t.length;
				for (; o < s && o < c && O(e[o], t[o]);) o++;
				for (; s > o && c > o && O(e[s - 1], t[c - 1]);) s--, c--;
				n.push({
					...a,
					path: i,
					index: o,
					removed: e.slice(o, s),
					added: t.slice(o, c)
				});
			} else if (D(e) && D(t)) {
				i.startsWith("/connections/") && Object.hasOwn(t, "from") && (a = { from: t.from });
				for (let o of /* @__PURE__ */ new Set([...Object.keys(e), ...Object.keys(t)])) {
					let s = i + "/" + o.replaceAll("~", "~0").replaceAll("/", "~1");
					Object.hasOwn(e, o) ? Object.hasOwn(t, o) ? r(e[o], t[o], s, a) : n.push({
						...a,
						path: s,
						before: e[o]
					}) : n.push({
						...a,
						path: s,
						after: t[o]
					});
				}
			} else n.push({
				...a,
				path: i,
				before: e,
				after: t
			});
		}
	}
	return r(e, t, "", {}), structuredClone(n);
}
// src/lib/waveform/view-edit.js
var A = {
	setView: ["view"],
	removeView: ["viewId"],
	renameView: ["viewId", "name"],
	reorderViews: ["ids"],
	updateView: ["viewId", "patch"],
	setWindow: ["viewId", "window"],
	removeWindow: ["viewId", "windowId"],
	renameWindow: [
		"viewId",
		"windowId",
		"name"
	],
	reorderWindows: ["viewId", "ids"],
	updateWindow: [
		"viewId",
		"windowId",
		"patch"
	],
	hideSignal: [
		"viewId",
		"windowId",
		"signalId"
	],
	showSignal: [
		"viewId",
		"windowId",
		"signalId"
	],
	renameSignal: ["signalId", "name"],
	removeSignal: ["signalId"]
};
function j(e, t, n) {
	let r = e?.find((e) => e.id === t);
	if (!r) throw Error(`Unknown ${n}: ${t}`);
	return r;
}
function M(e, t) {
	if (!Array.isArray(t) || t.length !== e.length || new Set(t).size !== t.length || t.some((t) => !e.some((e) => e.id === t))) throw Error("ids must be a permutation of all existing ids");
	return t.map((t) => e.find((e) => e.id === t));
}
function N(e, t, n) {
	h(t, n, "patch");
	for (let [n, r] of Object.entries(t)) r === null && ["label", "description"].includes(n) ? delete e[n] : e[n] = r;
}
function P(e, t) {
	let n = e.findIndex((e) => e.id === t?.id);
	n < 0 ? e.push(t) : e[n] = t;
}
function F(e, t) {
	if (t.op === "renameSignal" || t.op === "removeSignal") {
		let n = j(e.signals, t.signalId, "signal");
		t.op === "renameSignal" ? n.id = t.name : e.signals = e.signals.filter((e) => e !== n);
		for (let n of e.views ?? []) for (let e of n.windows) e.hide && (e.hide = t.op === "renameSignal" ? [...new Set(e.hide.map((e) => e === t.signalId ? t.name : e))] : e.hide.filter((e) => e !== t.signalId), e.hide.length || delete e.hide);
		return;
	}
	if (t.op === "setView") {
		e.views ??= [], P(e.views, t.view);
		return;
	}
	if (t.op === "reorderViews") {
		e.views = M(e.views ?? [], t.ids);
		return;
	}
	let n = j(e.views, t.viewId, "view");
	if (t.op === "removeView") {
		e.views = e.views.filter((e) => e !== n);
		return;
	}
	if (t.op === "renameView") {
		n.id = t.name;
		return;
	}
	if (t.op === "updateView") {
		N(n, t.patch, ["label", "description"]);
		return;
	}
	if (t.op === "setWindow") {
		P(n.windows, t.window);
		return;
	}
	if (t.op === "reorderWindows") {
		n.windows = M(n.windows, t.ids);
		return;
	}
	let r = j(n.windows, t.windowId, "window");
	switch (t.op) {
		case "removeWindow":
			n.windows = n.windows.filter((e) => e !== r);
			break;
		case "renameWindow":
			r.id = t.name;
			break;
		case "updateWindow":
			N(r, t.patch, [
				"from",
				"to",
				"label",
				"description"
			]);
			break;
		case "hideSignal":
			j(e.signals, t.signalId, "signal"), r.hide?.includes(t.signalId) || (r.hide ??= []).push(t.signalId);
			break;
		case "showSignal": r.hide && (r.hide = r.hide.filter((e) => e !== t.signalId), r.hide.length || delete r.hide);
	}
}
// src/lib/waveform/edit.js
function I(e, t) {
	let n = e.signals.find((e) => e.id === t);
	if (!n) throw Error("Unknown signal: " + t);
	return n;
}
function L(e, t) {
	if (t.edgeId !== void 0) {
		if (t.signalId !== void 0 || t.t !== void 0) throw Error("Choose edgeId or signalId/t");
		let n = C(e).get(t.edgeId);
		if (!n) throw Error("Unknown edge: " + t.edgeId);
		return n.change;
	}
	g(t.t, "t");
	let n = I(e, t.signalId).changes.find((e) => e[0] === t.t);
	if (!n) throw Error(`Unknown change: ${t.signalId} at ${t.t}`);
	return n;
}
function R(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e.links ?? []) n.locked && (t.has(n.from) || t.set(n.from, []), t.get(n.from).push(n));
	return t;
}
function ee(e, t, n) {
	if (!n.size) return;
	let r = R(e), i = C(t), a = C(e), o = new Map(n), s = [...n.keys()];
	for (let e = 0; e < s.length; e++) {
		let t = s[e];
		for (let e of r.get(t) ?? []) {
			if (!i.has(e.from) || !i.has(e.to) || !a.has(e.to)) throw Error("Locked link has a missing edge");
			let n = e.delay ?? i.get(e.to).change[0] - i.get(e.from).change[0], r = o.get(t) + n;
			if (o.has(e.to) && o.get(e.to) !== r) throw Error("Conflicting locked targets: " + e.to);
			o.has(e.to) || (o.set(e.to, r), s.push(e.to));
		}
	}
	for (let [e, t] of o) g(t, `edge ${e}`), a.get(e).change[0] = t;
}
function z(e) {
	return e.filter((t, n) => n === 0 || t[2] !== void 0 || t[1] !== e[n - 1][1]);
}
function B(e, t) {
	return e.findLast((e) => e[0] <= t)[1];
}
function te(e, t) {
	let n = new Map(t.map((e) => [e[2], e]));
	for (let t of e) if (t[2] !== void 0 && !n.has(t[2])) throw Error("Would remove named edge: " + t[2]);
	t.forEach((e, n) => {
		if (n && e[2] !== void 0 && e[1] === t[n - 1][1]) throw Error("Would erase named transition: " + e[2]);
	});
}
function ne(e, t) {
	if (g(e.from, "from"), g(e.to, "to"), e.from >= e.to || e.to > t) throw Error("Expected 0 <= from < to <= length");
}
function re(e, t) {
	let n = {
		...A,
		moveEdge: [
			"edgeId",
			"signalId",
			"t",
			"to",
			"followLocked"
		],
		shiftRange: [
			"signalIds",
			"from",
			"to",
			"delta",
			"includeMarkers",
			"followLocked"
		],
		insertTicks: ["at", "count"],
		deleteTicks: ["from", "to"],
		setValue: [
			"signalId",
			"from",
			"to",
			"value"
		],
		encodeBits: [
			"signalId",
			"bits",
			"zeroHigh",
			"oneHigh"
		],
		nameEdge: [
			"edgeId",
			"signalId",
			"t",
			"name"
		],
		followLocked: ["edgeId"],
		setSignal: ["signal"],
		setSignalDescription: ["signalId", "description"],
		setLinkDescription: [
			"from",
			"to",
			"description"
		],
		setMarkerDescription: ["markerId", "description"],
		setLinks: ["links"],
		setMarkers: ["markers"],
		updateDocument: ["patch"]
	};
	if (!t || !Object.hasOwn(n, t.op)) throw Error("Unknown operation: " + t?.op);
	if (Object.keys(t).some((e) => e !== "op" && !n[t.op].includes(e))) throw Error("Unknown operation field");
	if (t.followLocked !== void 0 && typeof t.followLocked != "boolean") throw Error("followLocked must be a boolean");
	if (t.includeMarkers !== void 0 && typeof t.includeMarkers != "boolean") throw Error("includeMarkers must be a boolean");
	if (Object.hasOwn(A, t.op)) {
		F(e, t);
		return;
	}
	let r = structuredClone(e), i = /* @__PURE__ */ new Map();
	switch (t.op) {
		case "moveEdge": {
			let n = L(e, t);
			if (!n[0]) throw Error("Initial value at 0 cannot be moved");
			n[0] = g(t.to, "to", 1), n[2] !== void 0 && i.set(n[2], n[0]);
			break;
		}
		case "shiftRange": {
			if (ne(t, e.length), !Number.isSafeInteger(t.delta)) throw Error("delta must be an integer");
			let n = t.signalIds ?? e.signals.map((e) => e.id);
			if (!Array.isArray(n) || new Set(n).size !== n.length) throw Error("signalIds must be a list of distinct ids");
			for (let r of n) for (let n of I(e, r).changes) if (!(n[0] < t.from || n[0] >= t.to)) {
				if (!n[0] && t.delta) throw Error("Initial values cannot shift away from 0");
				n[0] += t.delta, n[2] !== void 0 && i.set(n[2], n[0]);
			}
			if (t.includeMarkers ?? t.signalIds === void 0) for (let n of e.markers ?? []) for (let e of [
				"t",
				"from",
				"to"
			]) n[e] >= t.from && n[e] < t.to && (n[e] += t.delta);
			break;
		}
		case "insertTicks":
			if (g(t.at, "at"), g(t.count, "count", 1), t.at > e.length) throw Error("at exceeds length");
			e.length += t.count;
			for (let n of e.signals) for (let e of n.changes) e[0] && e[0] >= t.at && (e[0] += t.count);
			for (let n of e.markers ?? []) for (let e of [
				"t",
				"from",
				"to"
			]) n[e] >= t.at && (n[e] += t.count);
			e.grid && e.grid.offset >= t.at && (e.grid.offset += t.count);
			break;
		case "deleteTicks": {
			if (ne(t, e.length), t.to - t.from >= e.length) throw Error("Cannot delete the complete duration");
			let n = (e) => e < t.from ? e : e < t.to ? t.from : e - (t.to - t.from), r = new Set((e.links ?? []).flatMap((e) => [e.from, e.to]));
			for (let i of e.signals) {
				for (let e of i.changes) if (e[0] >= t.from && e[0] < t.to && r.has(e[2])) throw Error("Would delete referenced edge: " + e[2]);
				let e = i.changes.filter((e) => e[0] < t.from || e[0] >= t.to).map((e) => [
					n(e[0]),
					e[1],
					...e.slice(2)
				]);
				e.find((e) => e[0] === t.from) || e.push([t.from, B(i.changes, t.to)]), i.changes = z(e.sort((e, t) => e[0] - t[0]));
			}
			e.length -= t.to - t.from;
			for (let t of e.markers ?? []) for (let e of [
				"t",
				"from",
				"to"
			]) t[e] !== void 0 && (t[e] = n(t[e]));
			e.markers = e.markers?.filter((e) => e.t !== void 0 || e.from < e.to), e.grid && (e.grid.offset = n(e.grid.offset));
			break;
		}
		case "setValue": {
			ne(t, e.length);
			let n = I(e, t.signalId), r = n.changes;
			b(t.value, n.width, "value");
			let i = r.filter((e) => e[0] < t.from || e[0] >= t.to);
			i.push([
				t.from,
				t.value,
				...r.find((e) => e[0] === t.from)?.slice(2) ?? []
			]), t.to < e.length && !i.some((e) => e[0] === t.to) && i.push([t.to, B(r, t.to)]), n.changes = z(i.sort((e, t) => e[0] - t[0])), te(r, n.changes);
			break;
		}
		case "encodeBits": {
			if (!e.grid) throw Error("Bit encoding requires grid");
			let n = I(e, t.signalId), { ticksPerBit: r, offset: i } = e.grid;
			if (n.width !== 1 || !Array.isArray(t.bits) || !t.bits.length || t.bits.some((e) => e !== 0 && e !== 1)) throw Error("Expected a bit lane and binary bits");
			for (let e of ["zeroHigh", "oneHigh"]) if (g(t[e], e), t[e] > r) throw Error(e + " must not exceed ticksPerBit");
			if (i + t.bits.length * r > e.length) throw Error("Encoded bits exceed length");
			let a = [[0, 0]];
			t.bits.forEach((e, n) => {
				let o = i + n * r, s = e ? t.oneHigh : t.zeroHigh;
				o ? a.push([o, +!!s]) : a[0][1] = +!!s, s && s < r && a.push([o + s, 0]);
			}), a.push([i + t.bits.length * r, 0]);
			let o = z(a);
			for (let e of o) {
				let t = n.changes.find((t) => t[0] === e[0]);
				t?.[2] !== void 0 && e.push(t[2]);
			}
			te(n.changes, o), n.changes = o;
			break;
		}
		case "nameEdge": {
			let n = L(e, t);
			n[2] = t.name;
			break;
		}
		case "followLocked": {
			let n = (e.links ?? []).filter((e) => e.locked), r = R(e), a = C(e), o = [...new Set(n.map((e) => e.from))], s = new Set(n.map((e) => e.to)), c = /* @__PURE__ */ new Set(), l = t.edgeId === void 0 ? [...o.filter((e) => !s.has(e)), ...o] : [t.edgeId];
			for (let e of l) {
				if (c.has(e)) continue;
				let t = a.get(e);
				if (!t) throw Error("Unknown edge: " + e);
				i.set(e, t.change[0]);
				let n = [e];
				for (let e = 0; e < n.length; e++) c.has(n[e]) || (c.add(n[e]), n.push(...(r.get(n[e]) ?? []).map((e) => e.to)));
			}
			break;
		}
		case "setSignalDescription":
		case "setLinkDescription":
		case "setMarkerDescription": {
			if (!Object.hasOwn(t, "description") || t.description !== null && typeof t.description != "string") throw Error("description must be text or null to remove");
			let n = t.op === "setSignalDescription" ? [I(e, t.signalId)] : t.op === "setMarkerDescription" ? (e.markers ?? []).filter((e) => e.id === t.markerId) : (e.links ?? []).filter((e) => e.from === t.from && e.to === t.to);
			if (!n.length) throw Error(t.op === "setMarkerDescription" ? `Unknown marker: ${t.markerId}` : `Unknown link: ${t.from} -> ${t.to}`);
			for (let e of n) t.description === null ? delete e.description : e.description = t.description;
			break;
		}
		case "setSignal": {
			let n = e.signals.findIndex((e) => e.id === t.signal?.id);
			n < 0 ? e.signals.push(structuredClone(t.signal)) : e.signals[n] = structuredClone(t.signal);
			break;
		}
		case "setLinks":
			e.links = structuredClone(t.links);
			break;
		case "setMarkers":
			e.markers = structuredClone(t.markers);
			break;
		case "updateDocument":
			if (!t.patch || Object.keys(t.patch).some((e) => ![
				"title",
				"timescale",
				"length",
				"grid"
			].includes(e))) throw Error("Unsupported document field");
			Object.assign(e, structuredClone(t.patch));
			break;
		default: throw Error("Unknown operation: " + t?.op);
	}
	t.followLocked !== !1 && ee(e, r, i);
}
function ie(e, t, { allowProblems: n = !1 } = {}) {
	let r = x(e);
	Array.isArray(t) || m("operations", "expected a list"), typeof n != "boolean" && m("allowProblems", "expected a boolean");
	for (let [e, n] of t.entries()) try {
		re(r, structuredClone(n)), r = x(r);
	} catch (t) {
		throw Object.assign(Error(`ops[${e}] ${n?.op}: ${t.message}`, { cause: t }), { path: t.path ?? `ops[${e}]` });
	}
	let i = x(r), a = w(i);
	return !n && a.length && m(a[0].path, a[0].message), {
		document: i,
		diff: k(e, i),
		problems: a
	};
}
// src/lib/shared/svg.js
var V = (e) => String(e).replace(/[&<>"']/g, (e) => ({
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	"\"": "&quot;",
	"'": "&apos;"
})[e]);
// src/lib/waveform/marker-render.js
function ae(e) {
	let t = [], n = (e) => e.map((e) => `${e.x},${e.y}`).join(" ");
	for (let r of e) {
		let e = [r.fullText || r.id, r.marker.description].filter((e) => e !== void 0).join("\n");
		t.push(`<g data-marker="${V(r.id)}" data-marker-kind="${r.kind}" data-marker-row="${r.row}"><title>${V(e)}</title>`);
		for (let e of r.boundaryLines) t.push(`<path data-role="marker-boundary" d="M ${e.x} ${e.y1} V ${e.y2}" stroke="#be185d" stroke-width="0.75" stroke-opacity="0.4"${r.kind === "point" ? " stroke-dasharray=\"3 3\"" : ""}/>`);
		if (r.barBox) {
			let e = r.barBox;
			t.push(`<rect data-role="marker-span-bar" x="${e.x}" y="${e.y}" width="${e.width}" height="${e.height}" fill="#fef3c7" stroke="#d6b767" stroke-width="0.5"/>`);
		}
		for (let e of r.continuation) t.push(`<polyline data-role="marker-continuation" points="${n(e)}" fill="none" stroke="#92400e"/>`);
		r.flagBox && t.push(`<path data-role="marker-flag-stem" d="M ${r.anchorX} ${r.flagBox.y} V ${r.flagBox.y + r.flagBox.height}" stroke="#be185d"/>`, `<polygon data-role="marker-flag" points="${n(r.flagPoints)}" fill="#be185d"/>`), r.captionBox && t.push(`<text data-role="marker-label" x="${r.captionBox.x}" y="${r.captionBox.y + 11}" fill="${r.muted ? "#78716c" : "#713f12"}">${V(r.caption)}</text>`), t.push("</g>");
	}
	return t;
}
// src/lib/shared/text.js
var oe = Object.freeze({
	color: "#000000",
	fontSize: 12,
	backgroundColor: "#00000000",
	padding: 0,
	opacity: 1,
	backgroundOpacity: 1,
	hidden: !1
}), se = (e) => e.replace(/\r\n/g, "\n").split("\n");
function H(e, t = oe) {
	if (t.hidden) return {
		width: 0,
		height: 0
	};
	let n = se(e);
	return {
		width: Math.max(...n.map((e) => Array.from(e).reduce((e, t) => e + (t.codePointAt(0) <= 127 ? 8 : 16), 0))) * t.fontSize / 12,
		height: n.length * t.fontSize * 1.5
	};
}
// src/lib/waveform/arc-layout.js
function U(e, t, n, r, i, a, o = () => 0, s = 0) {
	let c = Math.max(s, n ? 24 + Math.min(n, 32) * 4 : 12), l = [{
		side: 1,
		room: a - Math.max(e, t)
	}, {
		side: -1,
		room: Math.min(e, t) - i
	}].sort((e, t) => t.room - e.room), u, d = Infinity;
	for (let n of l) for (let s = 0, l = 0; l < 513; s++) {
		let f = c + s * 2, p = n.side > 0 ? Math.max(e, t) + f : Math.min(e, t) - f;
		if (p < i + 4 || p > a - 4) break;
		if (!r.every((e) => Math.abs(e - p) >= 8)) continue;
		l++;
		let m = {
			side: n.side,
			sideX: p,
			reach: f
		}, h = o(m);
		if (h < 1e-6) return m;
		h < d && (u = m, d = h);
	}
	return u ? {
		...u,
		clearance: {
			status: "limited",
			reason: "no-clear-position",
			margin: 2,
			step: 2,
			maxCandidatesPerSide: 513,
			penalty: d
		}
	} : void 0;
}
function ce(e, t, n, r) {
	let i = {
		x: t.x + n.side * 2,
		y: t.y
	};
	if (e.signalIndex !== t.signalIndex) {
		let r = Math.sign(t.y - e.y), a = Math.min(6, Math.abs(t.y - e.y) / 4), o = {
			x: n.sideX,
			y: e.y + r * a
		}, s = {
			x: n.sideX,
			y: t.y - r * a
		};
		return [
			[
				{
					x: e.x,
					y: e.y
				},
				{
					x: n.sideX,
					y: e.y
				},
				{
					x: n.sideX,
					y: e.y + r * a / 2
				},
				o
			],
			[
				o,
				{
					x: n.sideX,
					y: o.y + (s.y - o.y) / 3
				},
				{
					x: n.sideX,
					y: o.y + 2 * (s.y - o.y) / 3
				},
				s
			],
			[
				s,
				{
					x: n.sideX,
					y: t.y - r * a / 2
				},
				{
					x: n.sideX,
					y: t.y
				},
				i
			]
		];
	}
	let a = (r.top + r.bottom) / 2, o = a - e.y, s = {
		x: n.sideX,
		y: a
	};
	return [[
		{
			x: e.x,
			y: e.y
		},
		{
			x: n.sideX,
			y: e.y
		},
		{
			x: n.sideX,
			y: a - o * .6
		},
		s
	], [
		s,
		{
			x: n.sideX,
			y: a + o * .6
		},
		{
			x: n.sideX,
			y: t.y
		},
		i
	]];
}
// src/lib/waveform/arc-clearance.js
function le(e, t, n, r, i) {
	if (e.signalIndex === t.signalIndex) return (e) => r.reduce((t, n) => t + (e.sideX >= n.left - 2 && e.sideX <= n.right + 2 ? n.bottom - n.top : 0), 0);
	let a = Math.min(e.signalIndex, t.signalIndex), o = Math.max(e.signalIndex, t.signalIndex), s = [...n.filter((e) => e.index >= a && e.index <= o).flatMap((e) => e.xs), ...i];
	return (e) => {
		let t = 0;
		for (let n of s) t += Math.max(0, 2 - Math.abs(e.sideX - n));
		for (let n of r) e.sideX >= n.left - 2 && e.sideX <= n.right + 2 && (t += n.bottom - n.top);
		return t;
	};
}
// src/lib/waveform/link-label-layout.js
var ue = (e, t, n, r) => ({
	x: e,
	y: t,
	width: n,
	height: r
}), W = (e) => {
	let t = e.map((e) => e.x), n = e.map((e) => e.y);
	return ue(Math.min(...t), Math.min(...n), Math.max(...t) - Math.min(...t), Math.max(...n) - Math.min(...n));
}, G = (e, t, n = 4) => e.x + e.width + n > t.x && t.x + t.width + n > e.x && e.y + e.height + n > t.y && t.y + t.height + n > e.y, K = (e, t) => ({
	x: (e.x + t.x) / 2,
	y: (e.y + t.y) / 2
});
function de(e, t = 6) {
	if (!t) return [W(e)];
	let [n, r, i, a] = e, o = K(n, r), s = K(r, i), c = K(i, a), l = K(o, s), u = K(s, c), d = K(l, u);
	return [...de([
		n,
		o,
		l,
		d
	], t - 1), ...de([
		d,
		u,
		c,
		a
	], t - 1)];
}
var q = (e) => ue(e.x, e.y - 12, e.width, e.height ?? 16), fe = (e) => ue(Math.min(e.x1, e.x2), e.y - 10, Math.abs(e.x2 - e.x1), 14);
function pe(e, t, n) {
	let r = Array.from({ length: t }, () => []), i = e.some((e) => e.route === "arc");
	for (let t of e) {
		if (t.route === "rail" || !t.labelText && t.link.delay === void 0) continue;
		let e = n(t.a.t), a = n(t.b.t), o = (e + a) / 2, s = Math.min(t.labelText ? o - t.labelWidth / 2 : Infinity, t.link.delay === void 0 ? Infinity : Math.min(e, a)), c = Math.max(t.labelText ? o + t.labelWidth / 2 : -Infinity, t.link.delay === void 0 ? -Infinity : Math.max(e, a)), l = Math.max(1, Math.ceil(((t.labelHeight ?? 16) + (t.link.delay === void 0 ? 0 : 18)) / 36)), u = i ? r[t.gutter].length : 0;
		for (; !i && Array.from({ length: l }, (e, n) => r[t.gutter][u + n] ?? []).some((e) => e.some(([e, t]) => !(c + 8 <= e || t + 8 <= s)));) u++;
		i && (t.annotationRow = u);
		for (let e = 0; e < l; e++) r[t.gutter][u + e] ??= [], r[t.gutter][u + e].push([s, c]);
	}
	return r.map((e) => e.length);
}
function me(e, t, n, r = !1, i = Infinity) {
	let a = e.some((e) => e.route === "arc"), o = !r && a, s = e.map((e) => ({
		bounds: W(e.points),
		boxes: e.pathKind === "polyline" ? e.points.slice(1).map((t, n) => W([t, e.points[n]])) : (e.curves ?? [e.points]).flatMap((e) => de(e))
	})), c = e.map((e) => W(e.arrow.points)), l = e.filter((e) => e.route === "rail").flatMap((e) => e.dimension ? [fe(e.dimension)] : []);
	for (let r of e) {
		if (r.route === "rail" || !r.label && !r.dimension) continue;
		let e = t[r.gutter], u = r.label?.width ?? 0, d = s.filter((t) => t.bounds.y + t.bounds.height >= e.top - 4 && t.bounds.y <= e.bottom + 4).flatMap((e) => e.boxes), f = r.samples.map((e) => e.x), p = Math.min(...f), m = Math.max(...f), h = Math.min(i - u - 8, Math.max(n + 3, (p + m - u) / 2)), g = Math.min(i - u - 8, Math.max(m, r.from.x, r.to.x) + 4), _ = Math.max(n + 3, p - u - 4), v, y = r.route === "arc" ? [
			"center",
			"left",
			"right",
			"shift"
		] : [
			"center",
			"right",
			"left",
			"shift"
		];
		Number.isFinite(i) && y.push("shift-left");
		for (let t of y) {
			for (let s = r.annotationRow ?? 0; s < e.trackCount && !v; s++) for (let u of [
				"above",
				"below",
				...s === e.trackCount - 1 ? ["bottom"] : []
			]) {
				let f = u !== "above", y = e.top + s * 36, b = r.label ? {
					...r.label,
					x: t === "center" ? h : t === "left" ? _ : g,
					y: u === "bottom" ? e.bottom - 5 - (r.label.height ?? 16) + 16 : y + (f ? 30 : 14)
				} : void 0, x = r.dimension ? {
					...r.dimension,
					y: y + (f ? 10 : 36 + (r.label?.height ?? 16) - 16)
				} : void 0;
				if (b && (b.y - 12 < e.top || b.y + 4 + (b.height ?? 16) - 16 > e.bottom - 1)) continue;
				let S = x ? fe(x) : void 0;
				if (S && l.some((e) => G(S, e))) continue;
				if (b && t === "shift" && a) {
					let e = q(b), t = [...[...d, ...c].map((e) => ({
						b: e,
						gap: 2
					})), ...[...l, ...S ? [S] : []].map((e) => ({
						b: e,
						gap: 4
					}))].filter(({ b: t, gap: n }) => e.y + e.height + n > t.y && t.y + t.height + n > e.y).sort((e, t) => e.b.x - t.b.x);
					for (let { b: e, gap: n } of t) G(q(b), e, n) && (b.x = e.x + e.width + n + .01);
				}
				if (b && t === "shift" && !a) {
					let e = q(b), t = [
						...d,
						...c,
						...l,
						...S ? [S] : []
					].filter((t) => e.y + e.height + 4 > t.y && t.y + t.height + 4 > e.y).sort((e, t) => e.x - t.x);
					for (let e of t) G(q(b), e) && (b.x = e.x + e.width + 8);
				}
				if (b && t === "shift-left") {
					let e = q(b), t = [...[...d, ...c].map((e) => ({
						b: e,
						gap: 2
					})), ...[...l, ...S ? [S] : []].map((e) => ({
						b: e,
						gap: 4
					}))].filter(({ b: t, gap: n }) => e.y + e.height + n > t.y && t.y + t.height + n > e.y).sort((e, t) => t.b.x - e.b.x);
					for (let { b: e, gap: n } of t) G(q(b), e, n) && (b.x = e.x - b.width - n - .01);
				}
				let C = b ? q(b) : void 0;
				if (!(C && (C.x < n + 3 || C.x + C.width > i - 8)) && !(o && C && Math.max(0, C.x - m, p - C.x - C.width) > 16) && !(C && [...d, ...c].some((e) => G(C, e, 2)) || C && [...l, ...S ? [S] : []].some((e) => G(C, e)))) {
					v = {
						label: b,
						dimension: x,
						row: s,
						placement: t
					};
					break;
				}
			}
			if (v) break;
		}
		if (!v) return r.gutter;
		if (r.label = v.label, r.dimension = v.dimension, r.row = v.row, r.labelPlacement = v.placement, v.label) {
			let e = Math.max(0, v.label.x - m, p - v.label.x - v.label.width);
			e > 16 && (r.labelClearance = {
				reason: "no-nearby-space",
				gap: e
			}), l.push(q(v.label));
		}
		v.dimension && l.push(fe(v.dimension));
	}
}
// src/lib/waveform/link-layout.js
var J = 36;
function he(e, t, n, r, i) {
	let a = t - e;
	if (a && Math.abs(a) <= 4) return;
	if (!a) {
		let a = 16 + n * 8, o = i - e >= e - r ? 1 : -1, s = e + o * a;
		return s < r || s > i ? void 0 : {
			x1: s,
			x2: s,
			end: t + o * 2,
			arrowX: -o
		};
	}
	let o = Math.sign(a), s = t - o * 2, c = Math.abs(s - e) / 2 + n * 6, l = e + o * c, u = s - o * c;
	if (!(Math.min(e, s, l, u) < r || Math.max(e, s, l, u) > i)) return {
		x1: l,
		x2: u,
		end: s,
		arrowX: o
	};
}
function ge(e) {
	return Array.from({ length: 65 }, (t, n) => {
		let r = n / 64, i = 1 - r, a = [
			i * i * i,
			3 * i * i * r,
			3 * i * r * r,
			r * r * r
		];
		return {
			x: e.reduce((e, t, n) => e + t.x * a[n], 0),
			y: e.reduce((e, t, n) => e + t.y * a[n], 0)
		};
	});
}
var Y = (e) => H(e.replace(/\s/g, " ")).width;
function _e(e, t) {
	let n = e.delay === void 0 ? "" : `${e.delay} ${/^\d/.test(t.timescale) ? "× " : ""}${t.timescale}`;
	return [e.label, n].filter((e) => e !== void 0 && e !== "").join(" · ");
}
function ve(e, t) {
	let n = [], r = "";
	for (let i of e.split(/\s+/)) {
		r && Y(r + " " + i) > t && (n.push(r), r = "");
		for (let e of i) Y(r + e) > t && r && (n.push(r), r = ""), r += e;
		r += " ";
	}
	return r.trim() && n.push(r.trimEnd()), n.map((e) => e.trimEnd());
}
function ye(e, { from: t, to: n, left: r, right: i, top: a, laneHeight: o, pixelsPerTick: s, linkRoute: c, labelRight: l = Infinity }) {
	let u = /* @__PURE__ */ new Map();
	e.signals.forEach((e, r) => e.changes.forEach(([i, , a], o) => {
		o && a && i >= t && i <= n && u.set(a, {
			signalIndex: r,
			signalId: e.id,
			t: i
		});
	}));
	let d = (e) => r + (e - t) * s, f = Array(e.signals.length ? Math.max(1, e.signals.length - 1) : 0).fill(0), p = [], h = [];
	for (let [t, n] of (e.links ?? []).entries()) {
		let a = u.get(n.from), o = u.get(n.to);
		if (!a || !o) continue;
		let s = Math.abs(a.signalIndex - o.signalIndex), l = a.signalIndex < o.signalIndex ? o.signalIndex - 1 : Math.min(o.signalIndex, Math.max(0, e.signals.length - 2)), m = he(d(a.t), d(o.t), f[l], r, i), g = s === 1 && m && f[l] < 8, _ = c === "rail" ? "rail" : g ? "local" : "arc", v;
		if (_ === "arc") {
			let e = h.filter((e) => [e.a.t, e.b.t].some((e) => e === a.t || e === o.t)).map((e) => e.bow.sideX);
			v = U(d(a.t), d(o.t), s, e, r, i), v ? (l = s ? Math.floor((a.signalIndex + o.signalIndex - 1) / 2) : l, h.push({
				a,
				b: o,
				bow: v
			})) : _ = "rail";
		}
		let y = _ === "rail" ? c === "rail" ? "forced" : "arc-no-space" : void 0, b = _ === "rail" ? void 0 : f[l]++;
		p.push({
			index: t,
			link: n,
			route: _,
			reason: _ === "rail" ? y : void 0,
			gutter: l,
			track: b,
			a,
			b: o,
			controls: m,
			bow: v,
			labelText: _e(n, e),
			labelWidth: Y(_e(n, e))
		});
	}
	for (let e of p) if (e.route === "local" && e.labelText) {
		if (new Set(p.filter((t) => t.route === "local" && t.labelText && t.gutter === e.gutter && t.link.to === e.link.to).map((e) => e.link.from)).size < 3) continue;
		let t = U(d(e.a.t), d(e.b.t), 1, [], r, i, void 0, Math.min(144, e.labelWidth) + 12);
		t && (e.dense = !0, e.bow = t, e.reason = "annotation-space");
	}
	for (let e of p) e.dense && (e.route = "arc");
	if (p.some((e) => e.route === "arc") || Number.isFinite(l)) for (let e of p) {
		let t = Number.isFinite(l) ? Math.min(144, l - r - 16) : 144;
		(e.route !== "rail" || Number.isFinite(l)) && e.labelWidth > t && (e.lines = ve(e.labelText, t), e.labelWidth = Math.max(...e.lines.map(Y)), e.labelHeight = 16 + (e.lines.length - 1) * 14);
	}
	let g = pe(p, f.length, d);
	for (let e of p) e.route === "arc" && e.a.signalIndex === e.b.signalIndex && (g[e.gutter] = Math.max(1, g[e.gutter]));
	let _ = [...g];
	function v(s = !1) {
		let c = g.map((e) => e ? 16 + e * J : 0), u = [];
		e.signals.forEach((e, t) => {
			u.push(t ? u[t - 1] + o + Math.max(0, c[t - 1] - (o - 24)) : a + o / 2);
		});
		let m = u.length ? u.at(-1) + o / 2 : a;
		u.length === 1 && f[0] && (m = Math.max(m, u[0] + 24 + c[0]));
		let h = c.map((e, t) => ({
			index: t,
			trackCount: g[t],
			linkCount: f[t],
			top: (u[t] ?? a) + 12,
			bottom: u[t + 1] === void 0 ? m : u[t + 1] - 12
		})), _ = e.signals.map((e, r) => ({
			index: r,
			y: u[r],
			xs: e.changes.filter((e, r) => r && e[0] >= t && e[0] <= n).map((e) => d(e[0]))
		})), v = [];
		if (e.grid) {
			let { offset: r, ticksPerBit: i } = e.grid;
			for (let e = r + Math.max(0, Math.ceil((t - r) / i)) * i; e <= n; e += i) v.push(d(e));
		}
		let y = h.filter((e) => p.filter((t) => t.dense && t.gutter === e.index && t.labelText).length > 1).map((e) => {
			let t = p.filter((t) => t.dense && t.gutter === e.index && t.labelText);
			return {
				...e,
				left: Math.min(...t.flatMap((e) => [d(e.a.t), d(e.b.t)])),
				right: Math.max(...t.map((e) => Math.max(d(e.a.t), d(e.b.t)) + e.labelWidth + 8))
			};
		}), b = [], x = 0, S = 0, C = p.map((e) => {
			let { link: t, route: n } = e, a = {
				...e.a,
				x: d(e.a.t),
				y: u[e.a.signalIndex]
			}, o = {
				...e.b,
				x: d(e.b.t),
				y: u[e.b.signalIndex]
			}, s, c, f, g, C, w = e.labelText, T = e.labelWidth;
			if (n === "local") {
				f = h[e.gutter].top + 26 + e.track * J;
				let t = e.controls;
				s = [
					{
						x: a.x,
						y: a.y
					},
					{
						x: t.x1,
						y: a.y
					},
					{
						x: t.x2,
						y: o.y
					},
					{
						x: t.end,
						y: o.y
					}
				];
			} else if (n === "arc") {
				f = h[e.gutter].top + 26 + e.track * J;
				let t = a.signalIndex === o.signalIndex ? [Math.min(a.y, h[e.gutter].top), Math.max(a.y, h[e.gutter].bottom)] : [Math.min(a.y, o.y) + 6, Math.max(a.y, o.y) - 6], n = b.filter((e) => [e.a.t, e.b.t].some((e) => e === a.t || e === o.t) || t[0] < e.extent[1] && e.extent[0] < t[1]).map((e) => e.bow.sideX), l = y.filter((e) => e.index > Math.min(a.signalIndex, o.signalIndex) && e.index + 1 < Math.max(a.signalIndex, o.signalIndex));
				if (a.signalIndex === o.signalIndex) for (let t of p) {
					if (t.route !== "local" || t.gutter !== e.gutter || !t.labelText) continue;
					let n = Math.max(d(t.a.t), d(t.b.t)) + 4 + (t.a.t === t.b.t ? .75 * (16 + t.track * 8) : 0);
					l.push({
						left: n,
						right: n + t.labelWidth + 8,
						top: h[e.gutter].top,
						bottom: h[e.gutter].bottom
					});
				}
				C = U(a.x, o.x, Math.abs(a.signalIndex - o.signalIndex), n, r, i, le(a, o, _, l, v), e.dense ? e.labelWidth + 12 : 0) ?? e.bow, b.push({
					a,
					b: o,
					bow: C,
					extent: t
				}), c = ce(a, o, C, h[e.gutter]), s = c.flatMap((e, t) => t ? e.slice(1) : e);
			} else {
				let n = i + 16 + x++ * 10, r = a.y + 16, c = o.y + (o.y <= a.y ? 16 : -16);
				s = [
					{
						x: a.x,
						y: a.y
					},
					{
						x: a.x,
						y: r
					},
					{
						x: n,
						y: r
					},
					{
						x: n,
						y: c
					},
					{
						x: o.x,
						y: c
					},
					{
						x: o.x,
						y: o.y
					}
				], Number.isFinite(l) ? (f = m + 26 + S * J, S += Math.max(1, Math.ceil(((e.labelHeight ?? 16) + (t.delay === void 0 ? 0 : 18)) / J))) : t.delay === void 0 ? (f = (r + c) / 2 + 8, g = n + 3) : f = m + 26 + S++ * J;
			}
			let E = t.delay === void 0 ? void 0 : {
				x1: a.x,
				x2: o.x,
				y: f + 10 + (n === "rail" && Number.isFinite(l) ? Math.max(0, (e.labelHeight ?? 16) - 16) : 0),
				delay: t.delay
			}, D = w ? {
				text: w,
				width: T,
				...e.lines ? {
					lines: e.lines,
					height: e.labelHeight
				} : {},
				x: g ?? (Math.abs(a.x - o.x) >= T + 8 ? (a.x + o.x - T) / 2 : Math.max(a.x, o.x) + 8),
				y: f - 8
			} : void 0;
			D && n === "rail" && Number.isFinite(l) && (D.x = Math.max(r + 3, Math.min(D.x, l - D.width - 8)));
			let O = n === "local" ? {
				x: e.controls.arrowX,
				y: 0
			} : n === "arc" ? {
				x: -C.side,
				y: 0
			} : {
				x: 0,
				y: Math.sign(o.y - s.at(-2).y)
			}, k = {
				x: o.x,
				y: o.y
			}, A = {
				x: k.x - O.x * 9,
				y: k.y - O.y * 9
			}, j = {
				tip: k,
				direction: O,
				points: [
					k,
					{
						x: A.x - O.y * 4.5,
						y: A.y + O.x * 4.5
					},
					{
						x: A.x + O.y * 4.5,
						y: A.y - O.x * 4.5
					}
				]
			};
			return {
				index: e.index,
				link: t,
				route: n,
				reason: e.reason,
				gutter: n === "rail" ? void 0 : e.gutter,
				track: e.track,
				...e.annotationRow === void 0 ? {} : { annotationRow: e.annotationRow },
				from: a,
				to: o,
				points: s,
				pathKind: n === "rail" ? "polyline" : c?.length > 1 ? "cubic-chain" : "cubic",
				...c ? {
					curves: c,
					bow: C
				} : {},
				samples: n === "rail" ? s.map((e) => ({ ...e })) : c ? c.flatMap((e, t) => ge(e).slice(+!!t)) : ge(s),
				arrow: j,
				label: D,
				dimension: E
			};
		}), w = me(C, h, r, s, l);
		if (w !== void 0) return { failed: w };
		let T = C.filter((e) => e.route !== "rail" && e.label).map((e) => e.label);
		for (let e of C) {
			let t = e.label;
			if (!t || e.route !== "rail") continue;
			if (Number.isFinite(l)) {
				T.push(t);
				continue;
			}
			let n = t.y - 12, r = t.y + 4, i = [];
			for (let e of C) if (e.pathKind !== "polyline") {
				let t = e.points.map((e) => e.x), a = e.points.map((e) => e.y);
				Math.max(...a) >= n && Math.min(...a) <= r && i.push([Math.min(...t) - 4, Math.max(...t) + 4]);
			} else e.points.slice(1).forEach((t, a) => {
				let o = e.points[a];
				Math.max(t.y, o.y) >= n && Math.min(t.y, o.y) <= r && i.push([Math.min(t.x, o.x) - 4, Math.max(t.x, o.x) + 4]);
			});
			for (let e of T) e.y + 4 >= n && e.y - 12 <= r && i.push([e.x - 4, e.x + e.width + 4]);
			i.sort((e, t) => e[0] - t[0]);
			for (let [e, n] of i) t.x <= n && t.x + t.width >= e && (t.x = n + 8);
			T.push(t);
		}
		return {
			laneYs: u,
			laneAreaBottom: m,
			linkRoutes: C,
			gutters: h,
			footerHeight: S * J
		};
	}
	let y;
	for (let e = 0; e <= p.length && (y = v(), y.failed !== void 0); e++) g[y.failed]++;
	if (y.failed !== void 0 && (y = v(!0)), y.failed === void 0) {
		let e = g.map((e, t) => Math.max(p.some((e) => e.route === "arc") ? _[t] : 0, ...y.linkRoutes.filter((e) => e.route !== "rail" && e.gutter === t && (e.label || e.dimension)).map((e) => Math.max(e.row + 1, Math.ceil((Math.max(e.label ? e.label.y + 4 + (e.label.height ?? 16) - 16 : -Infinity, e.dimension ? e.dimension.y + 4 : -Infinity) - y.gutters[t].top - 16) / 36)))));
		if (e.some((e, t) => e < g[t])) {
			let t = [...g];
			g.splice(0, g.length, ...e);
			let n = v(y.linkRoutes.some((e) => e.labelClearance));
			n.failed === void 0 ? y = n : g.splice(0, g.length, ...t);
		}
		return y;
	}
	m("render.links", "annotation row allocation exceeded link count");
}
// src/lib/waveform/marker-layout.js
var be = (e, t, n) => e.t === void 0 ? e.to > t && e.from < n : e.t >= t && e.t <= n, xe = (e) => (e ?? "").replace(/\s/g, " "), X = (e) => H(e).width;
function Se(e, t) {
	if (X(e) <= t) return e;
	if (t < X("…")) return "";
	let n = X("…"), r = "";
	for (let i of e) {
		if (n + X(i) > t) break;
		n += X(i), r += i;
	}
	return r.trimEnd() + "…";
}
function Ce(e, { from: t, to: n, left: r, right: i, axisTop: a }) {
	let o = (e) => r + (e - t) * (i - r) / (n - t), s = (e.markers ?? []).filter((e) => be(e, t, n)).map((e, a) => {
		let s = e.t !== void 0, c = o(Math.max(e.t ?? e.from, t)), l = o(Math.min(e.t ?? e.to, n)), u = c, d = l, f = "right", p = Math.min(8, i - r);
		if (s) {
			f = c + p + 4 + X(xe(e.label)) <= i || c - r < i - c ? "right" : "left";
			let t = e.label ? Math.min(X(xe(e.label)), X("…")) + 4 : 0;
			f === "right" ? d = Math.min(i, c + p + t) : u = Math.max(r, c - p - t);
		}
		return {
			marker: e,
			index: a,
			id: e.id,
			kind: s ? "point" : "span",
			start: c,
			end: l,
			lo: u,
			hi: d,
			side: f
		};
	}).sort((e, t) => e.lo - t.lo || e.index - t.index), c = [];
	for (let e of s) {
		let t = c.findIndex((t) => t.at(-1).hi <= e.lo && (t.at(-1).hi !== t.at(-1).lo || e.hi !== e.lo));
		t < 0 && (t = c.length, c.push([])), e.row = t, c[t].push(e);
	}
	let l = [];
	for (let e of c) for (let s = 0; s < e.length; s++) {
		let c = e[s], { marker: u, start: d, end: f, side: p } = c, m = a + 4 + c.row * 24, h = s ? e[s - 1].occupiedHi + 4 : r, g = s + 1 < e.length ? e[s + 1].lo - 4 : i, _ = u.label ?? "", v = xe(_), y, b, x, S;
		if (c.kind === "span") y = {
			x: d,
			y: m,
			width: f - d,
			height: 16
		}, x = d + 4, S = Math.max(0, f - d - 8), X(v) > S && X(v) <= g - f - 4 && (x = f + 4, S = g - x);
		else {
			let e = Math.min(8, p === "right" ? i - d : d - r);
			b = {
				x: p === "right" ? d : d - e,
				y: m,
				width: e,
				height: 16
			}, p === "right" ? (x = b.x + b.width + 4, S = Math.max(0, g - x)) : (S = Math.max(0, b.x - 4 - h), x = b.x - 4 - Math.min(X(v), S));
		}
		let C = Se(v, S), w = C ? {
			x,
			y: m + 1,
			width: X(C),
			height: 14
		} : null, T = c.kind === "point" ? [d] : [u.from, u.to].filter((e) => e >= t && e <= n).map(o), E = c.kind === "span" && u.from < t, D = c.kind === "span" && u.to > n, O = Math.min(5, (f - d) / 2), k = [];
		E && k.push([
			{
				x: d + O,
				y: m
			},
			{
				x: d,
				y: m + 8
			},
			{
				x: d + O,
				y: m + 16
			}
		]), D && k.push([
			{
				x: f - O,
				y: m
			},
			{
				x: f,
				y: m + 8
			},
			{
				x: f - O,
				y: m + 16
			}
		]);
		let A = b ? [
			{
				x: d,
				y: m
			},
			{
				x: d + (p === "right" ? b.width : -b.width),
				y: m + 4
			},
			{
				x: d,
				y: m + 8
			}
		] : void 0;
		c.occupiedHi = Math.max(c.hi, w ? w.x + w.width : c.hi), l.push({
			...u,
			id: c.id,
			marker: u,
			kind: c.kind,
			row: c.row,
			anchorX: d,
			...y ? { barBox: y } : {
				flagBox: b,
				flagPoints: A
			},
			box: y ?? b,
			captionBox: w,
			labelBox: w,
			caption: C,
			fullText: _,
			truncated: C !== v,
			clippedStart: E,
			clippedEnd: D,
			continuation: k,
			boundaryXs: T,
			muted: c.kind === "span" && (f - d) / (i - r) >= .95
		});
	}
	return l.sort((e, t) => e.anchorX - t.anchorX || e.row - t.row), {
		annotationRow: {
			box: {
				x: r,
				y: a,
				width: i - r,
				height: c.length ? c.length * 24 + 8 : 0
			},
			rowCount: c.length,
			rowHeight: 24
		},
		markerAnnotations: l
	};
}
function we(e) {
	return e.filter((e) => e.captionBox).map((e) => ({
		id: e.id,
		row: e.row,
		anchorX: e.anchorX,
		x: e.captionBox.x,
		y: e.captionBox.y + 11,
		width: e.captionBox.width,
		height: e.captionBox.height,
		lines: [e.caption],
		fullText: e.fullText,
		truncated: e.truncated
	}));
}
function Te(e, t) {
	let n = (e) => e ? {
		...e,
		y: e.y + t
	} : null, r = (e) => ({
		...e,
		y: e.y + t
	});
	return {
		...e,
		box: n(e.box),
		barBox: n(e.barBox),
		flagBox: n(e.flagBox),
		captionBox: n(e.captionBox),
		labelBox: n(e.labelBox),
		...e.flagPoints ? { flagPoints: e.flagPoints.map(r) } : {},
		continuation: e.continuation.map((e) => e.map(r)),
		boundaryLines: e.boundaryLines.map((e) => ({
			...e,
			y1: e.y1 + t,
			y2: e.y2 + t
		}))
	};
}
// src/lib/waveform/view-annotations.js
var Z = 10, Ee = (e) => {
	let t = 10 ** Math.floor(Math.log10(Math.max(1, e)));
	return Math.min(2 ** 53 - 1, [
		1,
		2,
		5,
		10
	].find((n) => n * t >= e) * t);
};
function De({ from: e, to: t, left: n, pixelsPerTick: r, tickStep: i, width: a, top: o = 64, suppressOverlaps: s = !1 }) {
	let c = [];
	for (let a = Math.ceil(e / i) * i; a <= t && !(c.length >= 1e4); a += i) c.push({
		t: a,
		x: n + (a - e) * r
	});
	c.length || c.push({
		t: e,
		x: n
	});
	let l = c.map((e) => {
		let t = H(String(e.t)), n = Math.max(8 + t.width / 2, Math.min(a - 8 - t.width / 2, e.x));
		return {
			...e,
			labelX: n,
			labelY: o - 14,
			labelBox: {
				x: n - t.width / 2,
				y: o - 26,
				width: t.width,
				height: 14
			}
		};
	});
	if (!s) return l;
	let u = [];
	for (let e of l) {
		let t = u.at(-1);
		e.labelVisible = !t || t.labelBox.x + t.labelBox.width + Z <= e.labelBox.x + 1e-6, e.labelVisible && u.push(e);
	}
	return l;
}
function Oe(e, t, n, r, i) {
	let a = Ee(Math.max(18, H(String(e)).width + Z, H(String(t)).width + Z) / n);
	for (let o = 0; o < 20; o++) {
		let o = De({
			from: e,
			to: t,
			left: r,
			pixelsPerTick: n,
			tickStep: a,
			width: i
		});
		if (o.every((e, t) => !t || o[t - 1].labelBox.x + o[t - 1].labelBox.width + Z <= e.labelBox.x + 1e-6)) return a;
		let s = Ee(a * 1.01);
		if (s === a) return a;
		a = s;
	}
	return a;
}
// src/lib/waveform/view-layout.js
function ke(e, t) {
	let n = [""];
	for (let r of String(e).replace(/\s/g, " ")) H(n.at(-1) + r).width > t && n.at(-1) && n.push(""), n[n.length - 1] += r;
	return n;
}
function Ae(e, t, n, r, i, a) {
	let o = (e) => ({
		...e,
		y: e.y + t
	}), s = {
		...e,
		index: n,
		viewId: r,
		windowId: i,
		from: {
			...o(e.from),
			laneIndex: e.from.signalIndex,
			signalIndex: a.get(e.from.signalId)
		},
		to: {
			...o(e.to),
			laneIndex: e.to.signalIndex,
			signalIndex: a.get(e.to.signalId)
		},
		points: e.points.map(o)
	};
	return e.samples && (s.samples = e.samples.map(o)), e.curves && (s.curves = e.curves.map((e) => e.map(o))), e.arrow && (s.arrow = {
		...e.arrow,
		tip: o(e.arrow.tip),
		points: e.arrow.points.map(o)
	}), e.label && (s.label = o(e.label)), e.dimension && (s.dimension = o(e.dimension)), s;
}
function je(e, t, n) {
	h(t, [
		"view",
		"width",
		"panelGap",
		"laneHeight",
		"labelWidth",
		"tickStep",
		"idPrefix",
		"linkRoute"
	], "options");
	let r = x(e), i = r.views?.find((e) => e.id === t.view);
	i || m("options.view", "unknown waveform view " + t.view), i.windows.length > 64 && m("render", "at most 64 panels may be displayed");
	let a = t.width ?? 1200, o = t.panelGap ?? 24, s = t.labelWidth ?? 160;
	(!Number.isFinite(a) || a < 320 || a > 1e5) && m("options.width", "expected 320..100000"), (!Number.isFinite(o) || o < 0 || o > 1e4) && m("options.panelGap", "expected 0..10000"), (!Number.isFinite(s) || s < 40 || s > a - 80) && m("options.labelWidth", "expected room for the plot within page width"), n({
		...r,
		title: "",
		length: 1,
		grid: void 0,
		views: void 0,
		signals: [],
		links: [],
		markers: []
	}, {
		from: 0,
		to: 1,
		pixelsPerTick: 1,
		tickStep: t.tickStep ?? 1,
		laneHeight: t.laneHeight,
		labelWidth: s,
		idPrefix: t.idPrefix,
		linkRoute: t.linkRoute
	});
	let c = C(r), l = w(r), u = new Map(r.signals.map((e, t) => [e.id, t])), d = r.views.indexOf(i), f = ke(`${r.title} — ${i.label ?? i.id}`, a - 24), p = {
		x: 0,
		y: 0,
		width: a,
		height: 20 + f.length * 18
	}, g = p.height, _ = 0, v = 0, y = 0, b = [], S = (r.links ?? []).map((e, t) => ({
		index: t,
		from: e.from,
		to: e.to,
		windows: []
	})), T = (r.links ?? []).map((e, t) => ({
		index: t,
		link: e,
		windows: []
	}));
	for (let [e, f] of i.windows.entries()) {
		let p = `views[${d}].windows[${e}]`, h = l.filter((e) => e.path === p || e.path.startsWith(p + ".")), x = h.some((e) => e.code === "WINDOW_RANGE" || e.code === "EMPTY_WINDOW"), C = new Set(f.hide ?? []), w = r.signals.filter((e) => !C.has(e.id)), E = new Set(w.map((e) => e.id)), D = [];
		for (let [e, t] of (r.links ?? []).entries()) {
			let n = c.get(t.from), r = c.get(t.to), i = [];
			n && r || i.push("missing-edge"), n && r && (!E.has(n.signal.id) || !E.has(r.signal.id)) && i.push("hidden-signal"), n && r && (n.change[0] < f.from || n.change[0] > f.to || r.change[0] < f.from || r.change[0] > f.to) && i.push("outside-window"), x && i.push("invalid-window"), i.length ? T[e].windows.push({
				windowId: f.id,
				reasons: i
			}) : D.push(e);
		}
		let O = ke(f.label ?? f.id, a - 24), k = f.description ? ke(f.description, a - 24) : [], A = 34 + 18 * O.length + 14 * k.length, j = {
			x: 0,
			y: g,
			width: a,
			height: A
		}, M = g + A, N = null, P = null;
		if (!x) {
			let { views: e, ...i } = r, o = {
				...i,
				title: "",
				signals: w,
				links: D.map((e) => r.links[e]),
				markers: (r.markers ?? []).filter((e) => be(e, f.from, f.to))
			}, c = f.to - f.from;
			P = (a - s) / c, N = n(o, {
				from: f.from,
				to: f.to,
				pixelsPerTick: P,
				labelWidth: s,
				laneHeight: t.laneHeight,
				tickStep: t.tickStep ?? Oe(f.from, f.to, P, s, a),
				linkRoute: t.linkRoute,
				idPrefix: t.idPrefix
			}, a);
			let l = N.linkRoutes.filter((e) => e.route === "rail").length;
			if (l) {
				let e = 16 + (l - 1) * 10 + 8;
				a - s - e < 32 && m("options.width", "too narrow for exterior link rails"), P = (a - s - e) / c, N = n(o, {
					from: f.from,
					to: f.to,
					pixelsPerTick: P,
					labelWidth: s,
					laneHeight: t.laneHeight,
					tickStep: t.tickStep ?? Oe(f.from, f.to, P, s, a),
					linkRoute: t.linkRoute,
					idPrefix: t.idPrefix
				}, a);
			}
		}
		let F = N?.height ?? 52, I = {
			x: 0,
			y: g,
			width: a,
			height: A + F
		}, L = (N?.lanes ?? []).map((e, t) => ({
			...e,
			y: e.y + M,
			signalIndex: u.get(e.id),
			laneIndex: t
		})), R = (N?.linkRoutes ?? []).map((e) => Ae(e, M, D[e.index], i.id, f.id, u));
		for (let e of R) S[e.index].windows.push(f.id);
		_ += L.length, y += R.length, v += L.reduce((e, t) => e + t.segments.length + t.edges.length, 0), (_ > 4096 || y > 8192 || v > 2e5) && m("render", "stacked view display limit exceeded; hide lanes or use fewer windows");
		let ee = (N?.tickLabels ?? []).map((e) => ({
			...e,
			y: e.labelY + M,
			labelY: e.labelY + M,
			labelBox: {
				...e.labelBox,
				y: e.labelBox.y + M
			}
		})), z = (N?.markerLabels ?? []).map((e) => ({
			...e,
			y: e.y + M
		})), B = (N?.markerAnnotations ?? []).map((e) => Te(e, M)), te = N ? {
			...N.annotationRow,
			box: {
				...N.annotationRow.box,
				y: N.annotationRow.box.y + M
			}
		} : null;
		b.push({
			id: f.id,
			viewId: i.id,
			windowIndex: e,
			window: f,
			box: I,
			titleBox: j,
			headingLines: O,
			descriptionLines: k,
			bodyBox: {
				x: 0,
				y: M,
				width: a,
				height: F
			},
			invalid: x,
			problems: h,
			from: f.from,
			to: f.to,
			pixelsPerTick: P,
			tickToX: N ? {
				origin: f.from,
				xAtOrigin: N.left,
				pixelsPerTick: P
			} : null,
			lanes: L,
			ticks: ee,
			linkRoutes: R,
			markers: B,
			markerAnnotations: B,
			annotationRow: te,
			markerLabels: z,
			layout: N
		}), g += I.height + (e === i.windows.length - 1 ? 0 : o);
	}
	return (!Number.isFinite(g) || g > 1e7) && m("render", "stacked SVG dimensions exceed the display limit"), {
		document: r,
		viewId: i.id,
		width: a,
		height: g,
		titleBox: p,
		titleLines: f,
		panels: b,
		linkPanels: S,
		linkRoutes: b.flatMap((e) => e.linkRoutes),
		notDrawnLinks: T.filter((e) => !S[e.index].windows.length),
		problems: l.filter((e) => e.path.startsWith(`views[${d}].`))
	};
}
// src/lib/waveform/layout.js
function Me(e, t = {}) {
	return t?.view === void 0 ? Ne(e, t) : je(e, t, Ne);
}
function Ne(e, t = {}, n) {
	h(t, [
		"from",
		"to",
		"pixelsPerTick",
		"laneHeight",
		"labelWidth",
		"tickStep",
		"idPrefix",
		"linkRoute"
	], "options"), t.idPrefix === void 0 || typeof t.idPrefix == "string" && /^[A-Za-z_][\w.-]*$/.test(t.idPrefix) || m("options.idPrefix", "expected an identifier");
	let r = t.linkRoute ?? "auto";
	[
		"auto",
		"local",
		"rail"
	].includes(r) || m("options.linkRoute", "expected auto, local or rail");
	let i = x(e), a = g(t.from ?? 0, "options.from"), o = g(t.to ?? i.length, "options.to");
	(a >= o || o > i.length) && m("options.to", "expected from < to <= length");
	let s = t.pixelsPerTick ?? 24, c = t.laneHeight ?? 56, l = t.labelWidth ?? 160;
	for (let [e, t] of Object.entries({
		pixelsPerTick: s,
		laneHeight: c,
		labelWidth: l
	})) (!Number.isFinite(t) || t <= 0) && m(`options.${e}`, "expected a positive finite number");
	(c < 40 || l < 40) && m("options", "laneHeight and labelWidth must be at least 40");
	let u = g(t.tickStep ?? 1, "options.tickStep", 1);
	(Math.max(0, Math.floor(o / u) - Math.ceil(a / u) + 1) + (i.grid ? Math.max(0, Math.floor((o - i.grid.offset) / i.grid.ticksPerBit) - Math.max(0, Math.ceil((a - i.grid.offset) / i.grid.ticksPerBit)) + 1) : 0) > 1e4 || i.signals.length > 512 || (i.links?.length ?? 0) > 512 || (i.markers?.length ?? 0) > 2048) && m("render", "display limit exceeded; use a shorter time window or larger tickStep");
	let d = l, f = d + (o - a) * s;
	(!Number.isFinite(f) || f <= d) && m("render", "SVG dimensions exceed the display limit");
	let p = Ce(i, {
		from: a,
		to: o,
		left: d,
		right: f,
		axisTop: 64
	}), _ = 64 + p.annotationRow.box.height, v = ye(i, {
		from: a,
		to: o,
		left: d,
		right: f,
		top: _,
		laneHeight: c,
		pixelsPerTick: s,
		linkRoute: r,
		labelRight: n
	}), y = v.linkRoutes.some((e) => e.route === "arc"), b = n ?? Math.max(f + (y ? 32 : 48), 24 + H(i.title).width, ...v.linkRoutes.map((e) => e.label ? e.label.x + e.label.width + 16 : Math.max(...e.points.map((e) => e.x)) + 16)), S = v.laneAreaBottom + v.footerHeight + 32, C = S - 16, w = (e) => d + (e - a) * s, T = i.signals.map((e, t) => {
		let n = v.laneYs[t], r = e.changes.flatMap((t, n) => {
			let r = Math.max(a, t[0]), s = Math.min(o, e.changes[n + 1]?.[0] ?? i.length);
			return r < s ? [{
				from: r,
				to: s,
				value: t[1],
				x1: w(r),
				x2: w(s)
			}] : [];
		}), s = e.changes.flatMap((e, t) => t && e[0] >= a && e[0] <= o ? [{
			t: e[0],
			id: e[2],
			x: w(e[0])
		}] : []);
		return {
			...e,
			y: n,
			segments: r,
			edges: s
		};
	});
	T.reduce((e, t) => e + t.segments.length + t.edges.length, 0) > 5e4 && m("render", "visible change limit exceeded; use a smaller time window");
	let E = p.markerAnnotations.map((e) => ({
		...e,
		boundaryLines: e.boundaryXs.map((e) => ({
			x: e,
			y1: _,
			y2: v.laneAreaBottom
		}))
	})), D = we(E), O = S;
	return (!Number.isFinite(b) || !Number.isFinite(O) || b > 1e7 || O > 1e7) && m("render", "SVG dimensions exceed the display limit"), {
		document: i,
		from: a,
		to: o,
		pixelsPerTick: s,
		tickStep: u,
		left: d,
		top: _,
		right: f,
		width: b,
		height: O,
		laneHeight: c,
		lanes: T,
		lanesBottom: v.laneAreaBottom,
		plotBottom: C,
		markerLabels: D,
		axisTop: 64,
		annotationRow: p.annotationRow,
		markerAnnotations: E,
		markers: E,
		...n === void 0 ? {} : { tickLabels: De({
			from: a,
			to: o,
			left: d,
			pixelsPerTick: s,
			tickStep: u,
			width: b,
			top: 64,
			suppressOverlaps: !0
		}) },
		linkRoutes: v.linkRoutes,
		gutters: v.gutters
	};
}
// src/lib/waveform/view-render.js
function Pe(e, t, n) {
	let r = (e, t, n, r, i = "") => `<text data-role="${r}" x="${t}" y="${n}" ${i}>${V(String(e))}</text>`, i = [`<svg xmlns="http://www.w3.org/2000/svg" width="${e.width}" height="${e.height}" viewBox="0 0 ${e.width} ${e.height}" font-family="monospace" font-size="12">`, `<rect width="${e.width}" height="${e.height}" fill="#ffffff"/>`];
	e.titleLines.forEach((e, t) => i.push(r(e, 12, 20 + t * 18, "waveform-view-title")));
	for (let [a, o] of e.panels.entries()) {
		i.push(`<g data-role="waveform-panel" data-view="${V(e.viewId)}" data-window="${V(o.id)}">`, `<rect x="${o.box.x}" y="${o.box.y}" width="${o.box.width}" height="${o.box.height}" fill="#ffffff" stroke="#cbd5e1"/>`), o.headingLines.forEach((e, t) => i.push(r(e, 12, o.titleBox.y + 20 + t * 18, "window-title")));
		let s = o.titleBox.y + 20 + o.headingLines.length * 18;
		o.descriptionLines.forEach((e, t) => i.push(r(e, 12, s + t * 14, "window-description", "font-size=\"10\" fill=\"#64748b\"")));
		let c = `${o.from}–${o.to} · ${o.to - o.from} ticks · ${o.invalid ? "invalid window" : `${Number(o.pixelsPerTick.toPrecision(6))} px/tick`}`;
		if (i.push(r(c, 12, o.titleBox.y + o.titleBox.height - 6, "window-range", "font-size=\"10\" fill=\"#475569\"")), o.layout) {
			let e = n(o.layout, `${t}-panel-${a}`);
			i.push(e.replace("<svg ", `<svg x="${o.bodyBox.x}" y="${o.bodyBox.y}" `));
		} else i.push(r(o.problems.map((e) => e.message).join("; "), 12, o.bodyBox.y + 24, "window-problem", "fill=\"#b91c1c\""));
		i.push("</g>");
	}
	return i.push("</svg>"), i.join("\n");
}
// src/lib/waveform/render.js
function Fe(e, t = {}) {
	return Ie(Me(e, t), t.idPrefix);
}
function Ie(e, t = "blockflow-waveform") {
	if (e.panels) return Pe(e, t, Ie);
	let n = e.axisTop ?? e.top, r = V(t), i = (t) => e.left + (t - e.from) * e.pixelsPerTick, a = (e, t, n, r = "") => `<text x="${t}" y="${n}" ${r}>${V(String(e))}</text>`, o = [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${e.width}" height="${e.height}" viewBox="0 0 ${e.width} ${e.height}" font-family="monospace" font-size="12">`,
		`<rect width="${e.width}" height="${e.height}" fill="#ffffff"/>`,
		`<defs><clipPath id="${r}-lane-labels"><rect width="${e.left - 8}" height="${e.height}"/></clipPath></defs>`,
		a(e.document.title, 12, 20, "data-role=\"waveform-title\""),
		a(e.document.timescale, 12, 44)
	];
	if (e.tickLabels) for (let t of e.tickLabels) o.push(`<path data-role="tick-grid" data-t="${t.t}" d="M ${t.x} ${n - 8} V ${e.plotBottom}" stroke="#e3e8ef"/>`, ...t.labelVisible === !1 ? [] : [a(t.t, t.labelX, t.labelY, "data-role=\"tick-label\" text-anchor=\"middle\"")]);
	else for (let t = Math.ceil(e.from / e.tickStep) * e.tickStep; t <= e.to; t += e.tickStep) o.push(`<path data-role="tick-grid" data-t="${t}" d="M ${i(t)} ${n - 8} V ${e.plotBottom}" stroke="#e3e8ef"/>`, a(t, i(t), n - 14, "text-anchor=\"middle\""));
	if (e.document.grid) {
		let { ticksPerBit: t, offset: n } = e.document.grid;
		for (let r = Math.max(0, Math.ceil((e.from - n) / t)); n + r * t <= e.to; r++) {
			let s = n + r * t;
			o.push(`<path data-role="bit-grid" data-bit="${r}" data-t="${s}" d="M ${i(s)} 32 V ${e.plotBottom}" stroke="#8da0b8" stroke-dasharray="4 3"/>`, a(`${e.document.grid.label ?? "bit"} ${r}`, i(s) + 3, 34));
		}
	}
	o.push(...ae(e.markerAnnotations)), e.lanes.forEach((e, t) => {
		let n = e.style?.color ?? "#2457a6";
		o.push(`<g data-signal="${V(e.id)}" data-role="waveform-lane"${e.port ? ` data-port="${V(e.port)}"` : ""}>`, a(e.scope ? `${e.scope}/${e.label}` : e.label, 12, e.description ? e.y - 4 : e.y + 4, `data-role="signal-label" clip-path="url(#${r}-lane-labels)"`)), e.description && o.push(a(e.description, 12, e.y + 12, `data-role="signal-description" font-size="10" fill="#64748b" clip-path="url(#${r}-lane-labels)"`)), e.segments.forEach((i, s) => {
			let { x1: c, x2: l, value: u, from: d, to: f } = i, p = `${r}-segment-${t}-${s}`;
			if (o.push(`<g data-role="value-segment" data-signal="${V(e.id)}" data-from="${d}" data-to="${f}">`), e.width === 1 && (u === 0 || u === 1)) o.push(`<path d="M ${c} ${e.y + (u ? -12 : 12)} H ${l}" fill="none" stroke="${n}" stroke-width="2"/>`);
			else {
				let t = Math.min(6, (l - c) / 3), r = u === "x" ? "#ffeded" : u === "z" ? "#eef0ff" : "#eef5ff";
				o.push(`<path d="M ${c} ${e.y} L ${c + t} ${e.y - 12} H ${l - t} L ${l} ${e.y} L ${l - t} ${e.y + 12} H ${c + t} Z" fill="${r}" stroke="${n}"${u === "z" ? " stroke-dasharray=\"3 3\"" : ""}/>`), o.push(`<defs><clipPath id="${p}"><rect x="${c}" y="${e.y - 12}" width="${l - c}" height="24"/></clipPath></defs>`, a(u, (c + l) / 2, e.y + 4, `text-anchor="middle" clip-path="url(#${p})" data-role="segment-value"`));
			}
			o.push("</g>");
		});
		for (let t of e.edges) o.push(`<path data-edge="${V(e.id + ":" + t.t)}"${t.id ? ` data-edge-id="${V(t.id)}"` : ""} data-signal="${V(e.id)}" data-t="${t.t}" d="M ${t.x} ${e.y - 12} V ${e.y + 12}" stroke="${n}" stroke-width="2"/>`);
		o.push("</g>");
	});
	let s = [];
	for (let t of e.linkRoutes) {
		let { link: e, points: n, label: r, dimension: i, arrow: o } = t, c = t.pathKind === "polyline" ? n.map((e, t) => `${t ? "L" : "M"} ${e.x} ${e.y}`).join(" ") : `M ${n[0].x} ${n[0].y} ${(t.curves ?? [n]).map((e) => `C ${e.slice(1).map((e) => `${e.x} ${e.y}`).join(" ")}`).join(" ")}`;
		if (s.push(`<g data-link="${V(e.from + " -> " + e.to)}" data-from-edge="${V(e.from)}" data-to-edge="${V(e.to)}" data-route="${t.route}">`), e.description !== void 0 && s.push(`<title>${V(e.description)}</title>`), t.route === "arc" && s.push(`<path data-role="link-halo" d="${c}" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" pointer-events="none"/>`), s.push(`<path data-role="link-path" d="${c}" fill="none" stroke="#c2410c" stroke-width="1.6"/>`, `<polygon data-role="link-arrow" points="${o.points.map((e) => `${e.x},${e.y}`).join(" ")}" fill="#c2410c"/>`), i) {
			let { x1: e, x2: t, y: n, delay: r } = i, a = Math.min(e, t), o = Math.max(e, t), c = Math.min(3, (o - a) / 3);
			s.push(`<g data-role="delay-dimension" data-delay="${r}" stroke="#c2410c" stroke-width="0.7" stroke-opacity="0.55" fill="none">`, `<path d="M ${e} ${n - 10} V ${n + 4} M ${t} ${n - 10} V ${n + 4} M ${a} ${n} H ${o}"/>`), c && s.push(`<path d="M ${a + c} ${n - 2} L ${a} ${n} L ${a + c} ${n + 2} M ${o - c} ${n - 2} L ${o} ${n} L ${o - c} ${n + 2}"/>`), s.push("</g>");
		}
		if (r) {
			let e = t.labelPlacement === "center" ? "middle" : t.labelPlacement === "left" ? "end" : void 0, n = r.x + (e === "middle" ? r.width / 2 : e === "end" ? r.width : 0);
			r.lines ? s.push(`<text x="${n}" y="${r.y}" data-role="link-label" fill="#c2410c"${e ? ` text-anchor="${e}"` : ""}>${r.lines.map((e, t) => `<tspan x="${n}" y="${r.y + t * 14}">${V(e)}</tspan>`).join("")}</text>`) : s.push(a(r.text, n, r.y, `data-role="link-label" fill="#c2410c"${e ? ` text-anchor="${e}"` : ""}`));
		}
		s.push("</g>");
	}
	return o.push(...s), o.push("</svg>"), o.join("\n");
}
// src/lib/waveform/vcd.js
var Le = {
	s: 1000000000000000n,
	ms: 1000000000000n,
	us: 1000000000n,
	ns: 1000000n,
	ps: 1000n,
	fs: 1n
};
function Re(e) {
	typeof e != "string" && m("timescale", "expected text");
	let t = /^(1|10|100)(s|ms|us|ns|ps|fs)$/.exec(e.replace(/\s+/g, ""));
	return t || m("timescale", "expected a VCD timescale such as 1ns or 10ps"), BigInt(t[1]) * Le[t[2]];
}
function ze(e, t = {}) {
	return Ve(e, t, !1);
}
function Be(e, t = {}) {
	return Ve(e, t, !0);
}
function Ve(e, t, n) {
	h(t, n ? [
		"maxBytes",
		"maxDeclarations",
		"maxChanges"
	] : [
		"signals",
		"from",
		"to",
		"timescale",
		"maxBytes",
		"maxSignals",
		"maxChanges",
		"maxDeclarations",
		"title"
	], "options"), typeof e != "string" && m("vcd", "expected text");
	let r = t.maxBytes ?? 16777216, i = t.maxDeclarations ?? 1e5, a = t.maxSignals ?? 256, o = t.maxChanges ?? 2e5;
	for (let [e, t] of Object.entries({
		maxBytes: r,
		maxSignals: a,
		maxChanges: o,
		maxDeclarations: i
	})) g(t, `options.${e}`, 1);
	(e.length > r || new TextEncoder().encode(e).length > r) && m("vcd", "input exceeds maxBytes"), t.signals !== void 0 && (!Array.isArray(t.signals) || t.signals.some((e) => typeof e != "string")) && m("options.signals", "expected a list of VCD names");
	let s = t.signals === void 0 ? null : new Set(t.signals), c = /* @__PURE__ */ new Set(), l = [], u = [], d = /* @__PURE__ */ new Map(), f = /* @__PURE__ */ new Set(), p = e.matchAll(/\S+/g), _ = 0, v = () => (++_ > 2e6 && m("vcd", "token limit exceeded"), p.next().value?.[0]);
	function y() {
		let e = [], t;
		for (; (t = v()) !== void 0 && t !== "$end";) e.push(t);
		return t === void 0 && m("vcd", "unterminated directive"), e;
	}
	let b, S = 0, C, w = "tick", T = !1, E = 0, D = 0, O = !1;
	for (; (b = v()) !== void 0;) {
		if ([
			"$comment",
			"$date",
			"$version"
		].includes(b)) {
			y();
			continue;
		}
		if (b === "$timescale") {
			T && m("vcd", "timescale after definitions"), w = y().join(""), Re(w);
			continue;
		}
		if (b === "$scope") {
			let e = y();
			(T || e.length !== 2) && m("vcd.scope", "invalid scope"), l.push(e[1]);
			continue;
		}
		if (b === "$upscope") {
			(y().length || !l.length || T) && m("vcd.scope", "unbalanced upscope"), l.pop();
			continue;
		}
		if (b === "$var") {
			let [e, t, r, p] = [
				v(),
				v(),
				v(),
				v()
			], h = v(), _ = h === "$end" ? [] : [h];
			h !== "$end" && v() !== "$end" && m("vcd.var", "unterminated declaration"), !T && ["wire", "reg"].includes(e) && r && p || m("vcd.var", "expected wire/reg width code reference"), /^\d+$/.test(t) || m("vcd.var.width", "expected integer width");
			let y = g(Number(t), "vcd.var.width", 1);
			y > 4096 && m("vcd.var.width", "maximum width is 4096"), (_.length > 1 || _.length && !/^\[-?\d+(?::-?\d+)?\]$/.test(_[0])) && m("vcd.var", "unsupported reference range");
			let b = [...l, p].join("."), x = b + _.join("");
			f.has(x) && m("vcd.var", "duplicate signal name " + x), f.add(x), f.size > i && m("vcd.var", "declaration count exceeds maxDeclarations");
			let S = !n && (!s || s.has(x) || s.has(b));
			s?.has(x) && c.add(x), s?.has(b) && c.add(b);
			let C = {
				type: e,
				width: y,
				name: x,
				reference: b,
				label: p + _.join(""),
				scope: l.join("."),
				selected: S,
				...S ? { changes: [[0, y === 1 ? "x" : "b" + "x".repeat(y)]] } : {}
			};
			S && ++D > o && m("vcd.changes", "initial values exceed maxChanges"), d.has(r) && d.get(r)[0].width !== y && m("vcd.var", "alias width disagrees"), d.has(r) || d.set(r, []), d.get(r).push(C), (S || n) && u.push(C), !n && u.length > a && m("vcd.signals", "selected lane count exceeds maxSignals");
			continue;
		}
		if (b === "$enddefinitions") {
			(y().length || l.length || T) && m("vcd", "invalid enddefinitions"), T = !0;
			continue;
		}
		if ([
			"$dumpvars",
			"$dumpall",
			"$dumpon",
			"$dumpoff"
		].includes(b)) {
			(!T || O) && m("vcd", "invalid dump block"), O = !0;
			continue;
		}
		if (b === "$end") {
			O || m("vcd", "unexpected $end"), O = !1;
			continue;
		}
		if (T || m("vcd", "expected declarations and $enddefinitions"), b.startsWith("#")) {
			/^#\d+$/.test(b) || m("vcd.time", "expected integer timestamp");
			let e = g(Number(b.slice(1)), "vcd.time");
			e < S && m("vcd.time", "time must not decrease"), C ??= e, S = e;
			continue;
		}
		C ??= S;
		let e, t;
		/^[01xz]/i.test(b) ? (t = b[0].toLowerCase(), e = b.slice(1)) : /^b[01xz]+$/i.test(b) ? (t = b.toLowerCase(), e = v()) : m("vcd.value", "unsupported value token " + b);
		let r = d.get(e);
		r || m("vcd.value", "unknown identifier code " + e), ++E > o && m("vcd.changes", "change count exceeds maxChanges");
		let p = r[0].width;
		if (t.startsWith("b")) {
			let e = t.slice(1);
			e.length > p && m("vcd.value", "vector exceeds declared width"), e = e.padStart(p, ["x", "z"].includes(e[0]) ? e[0] : "0"), t = p === 1 ? e === "0" ? 0 : e === "1" ? 1 : e : "b" + e;
		} else p !== 1 && m("vcd.value", "scalar change on a vector"), (t === "0" || t === "1") && (t = Number(t));
		for (let e of r) if (e.selected) {
			let n = e.changes, r = n.at(-1);
			r[0] === S ? r[1] = t : r[1] !== t && (++D > o && m("vcd.changes", "stored change count exceeds maxChanges"), n.push([S, t])), n.length > 1 && n.at(-1)[1] === n.at(-2)[1] && n.pop();
		}
	}
	if (T || m("vcd", "missing $enddefinitions"), O && m("vcd", "unterminated dump block"), n) return {
		signals: u.map(({ name: e, reference: t, width: n, type: r, scope: i }) => ({
			name: e,
			reference: t,
			width: n,
			type: r,
			scope: i
		})),
		timescale: w,
		firstTimestamp: C ?? 0,
		lastTimestamp: S
	};
	if (s) for (let e of s) c.has(e) || m("options.signals", "unknown VCD name " + e);
	let k = g(t.from ?? 0, "options.from"), A = g(t.to ?? Math.max(1, S), "options.to", 1);
	(k >= A || A > Math.max(1, S)) && m("options.to", "expected from < to within recorded duration");
	let j = t.timescale ?? w, M = j === w ? 1n : Re(w), N = j === w ? 1n : Re(j);
	function P(e) {
		let t = BigInt(e) * M;
		return t % N && m("options.timescale", "conversion produces fractional ticks"), g(Number(t / N), "converted time");
	}
	let F = /* @__PURE__ */ new Set(), I = u.map((e) => {
		let t = e.name.replace(/[^\w.-]/g, "_");
		/^[A-Za-z_]/.test(t) || (t = "signal_" + t);
		let n = t;
		for (let e = 2; F.has(t); e++) t = n + "_" + e;
		F.add(t);
		let r = e.changes.findLast((e) => e[0] <= k)[1];
		return {
			id: t,
			label: e.label,
			width: e.width,
			scope: e.scope,
			changes: [[0, r], ...e.changes.filter((e) => e[0] > k && e[0] <= A).map((e) => [P(e[0] - k), e[1]])]
		};
	});
	return x({
		format: "blockflow-waveform",
		version: 1,
		title: t.title ?? "Imported VCD",
		timescale: j,
		length: P(A - k),
		signals: I
	});
}
// src/cli/edit-file.js
function He(e, t) {
	try {
		return JSON.parse(e.replace(/^\uFEFF/, ""));
	} catch (e) {
		throw Error(t + ": " + e.message, { cause: e });
	}
}
function Ue(e, t) {
	let n = t.match(/\n([ \t]+)"/)?.[1] ?? (t.includes("\n") ? 2 : void 0), r = t.includes("\r\n") ? "\r\n" : "\n";
	return (t.startsWith("﻿") ? "﻿" : "") + JSON.stringify(e, null, n).replaceAll("\n", r) + (t.endsWith("\n") ? r : "");
}
async function We(e, r, s) {
	let l = e + ".blockflow-edit.lock", u = await t(l, "wx");
	try {
		let l = e + "." + c() + ".tmp", u = await t(l, "wx", (await a(e)).mode);
		try {
			try {
				await u.writeFile(Ue(s, r), "utf8");
			} finally {
				await u.close();
			}
			if (await n(e, "utf8") !== r) throw Error("Diagram changed during apply: " + e);
			await i(l, e);
		} finally {
			await o(l).catch((e) => {
				if (e.code !== "ENOENT") throw e;
			});
		}
	} finally {
		await u.close(), await o(l);
	}
}
// src/cli/waveform-edit.js
var Ge = "waveform-cli-b2b0904cffcd6acf9a4d";
function Ke(e) {
	let t = x(e);
	return {
		document: t,
		...t.views ? { views: structuredClone(t.views) } : {},
		edges: t.signals.flatMap((e) => e.changes.flatMap(([t, , n], r) => n && r > 0 ? [{
			id: n,
			signalId: e.id,
			t
		}] : [])),
		problems: w(t)
	};
}
async function qe(t, n, a) {
	if (t === "-") {
		process.stdout.write(n);
		return;
	}
	let d = await r(t).catch((e) => {
		if (e.code === "ENOENT") return u(t);
		throw e;
	}), f = (e) => process.platform === "win32" ? e.toLowerCase() : e;
	if (f(d) === f(a)) throw Error("Output must differ from source file: " + t);
	await e(l(d), { recursive: !0 });
	let p = d + "." + c() + ".tmp";
	try {
		await s(p, n, { flag: "wx" }), await i(p, d);
	} finally {
		await o(p).catch((e) => {
			if (e.code !== "ENOENT") throw e;
		});
	}
}
var Je = "Usage:\n  node waveform-edit.mjs inspect waveform.json\n  node waveform-edit.mjs check waveform.json\n  node waveform-edit.mjs apply waveform.json --ops ops.json [--allow-problems] [--write]\n  node waveform-edit.mjs export waveform.json -o out.svg [--format svg|json] [--from N --to N --tick-step N] [--link-route auto|local|rail]\n  node waveform-edit.mjs export waveform.json -o stages.svg --view VIEW_ID [--width N --panel-gap N]\n  node waveform-edit.mjs vcd-list capture.vcd [--max-bytes N --max-declarations N --max-changes N]\n  node waveform-edit.mjs import-vcd capture.vcd [-o out.json] [--signals top.clk,top.data] [--from N --to N --timescale 1ns]\n  node waveform-edit.mjs --help | --version\napply (alias: edit) previews {diff,problems}; only --write replaces a validated waveform.\n--ops - reads JSON operations from stdin. --allow-problems permits draft diagnostics.\nexport/import-vcd -o - writes only the exported data to stdout. Source files are protected.", Q = { type: "string" }, Ye = { type: "boolean" }, $ = {
	"max-bytes": Q,
	"max-declarations": Q,
	"max-changes": Q
}, Xe = {
	inspect: {},
	check: {},
	apply: {
		ops: Q,
		write: Ye,
		"allow-problems": Ye
	},
	export: {
		view: Q,
		width: Q,
		"panel-gap": Q,
		output: {
			...Q,
			short: "o"
		},
		format: Q,
		from: Q,
		to: Q,
		"tick-step": Q,
		"pixels-per-tick": Q,
		"lane-height": Q,
		"label-width": Q,
		"id-prefix": Q,
		"link-route": Q
	},
	"vcd-list": $,
	"import-vcd": {
		...$,
		output: {
			...Q,
			short: "o"
		},
		signals: Q,
		from: Q,
		to: Q,
		timescale: Q,
		title: Q,
		"max-signals": Q
	}
};
function Ze(e, t) {
	let n = {};
	for (let r of t) if (e[r] !== void 0) {
		let t = r.replace(/-([a-z])/g, (e, t) => t.toUpperCase()), i = e[r];
		if ([
			"timescale",
			"title",
			"id-prefix",
			"link-route",
			"view"
		].includes(r)) n[t] = i;
		else {
			if (!/^\d+(?:\.\d+)?$/.test(i) || !Number.isFinite(Number(i))) throw Error("--" + r + ": expected a nonnegative number");
			n[t] = Number(i);
		}
	}
	return n;
}
async function Qe(e) {
	if (e.length === 1 && [
		"--help",
		"-h",
		"--version"
	].includes(e[0])) {
		console.log(e[0] === "--version" ? Ge : Je);
		return;
	}
	let [t, ...i] = e;
	if (t === "edit" && (t = "apply"), !Object.hasOwn(Xe, t)) throw Error(Je);
	let { values: a, positionals: o } = f({
		args: i,
		allowPositionals: !0,
		options: Xe[t]
	});
	if (o.length !== 1) throw Error("Expected one input filename\n" + Je);
	let s = await r(o[0]), c = await n(s, "utf8");
	if (t === "vcd-list" || t === "import-vcd") {
		let e = Ze(a, [...Object.keys($), ...t === "import-vcd" ? [
			"max-signals",
			"from",
			"to",
			"timescale",
			"title"
		] : []]);
		a.signals !== void 0 && (e.signals = a.signals.split(",").map((e) => e.trim()));
		let n = t === "vcd-list" ? Be(c.replace(/^\uFEFF/, ""), e) : ze(c.replace(/^\uFEFF/, ""), e), r = JSON.stringify(n, null, 2) + "\n";
		t === "import-vcd" ? await qe(a.output ?? "-", r, s) : process.stdout.write(r);
		return;
	}
	let l = He(c, o[0]);
	if (t === "inspect" && console.log(JSON.stringify(Ke(l), null, 2)), t === "check") {
		let e = w(l);
		console.log(JSON.stringify(e, null, 2)), e.length && (process.exitCode = 1);
	}
	if (t === "apply") {
		if (!a.ops) throw Error("apply requires --ops FILE or --ops -");
		let e = "";
		if (a.ops === "-") {
			process.stdin.setEncoding("utf8");
			for await (let t of process.stdin) e += t;
		} else e = await n(a.ops, "utf8");
		let t = ie(l, He(e, a.ops), { allowProblems: a["allow-problems"] ?? !1 });
		a.write && t.diff.length && await We(s, c, t.document), console.log(JSON.stringify({
			diff: t.diff,
			problems: t.problems
		}, null, 2));
	}
	if (t === "export") {
		if (!a.output) throw Error("export requires -o FILE or -o -");
		let e = a.format ?? "svg";
		if (!["svg", "json"].includes(e)) throw Error("Unsupported format: " + e);
		let t = Ze(a, [
			"view",
			"width",
			"panel-gap",
			"from",
			"to",
			"tick-step",
			"pixels-per-tick",
			"lane-height",
			"label-width",
			"id-prefix",
			"link-route"
		]);
		if (e === "json" && Object.keys(t).length) throw Error("Rendering options require --format svg");
		let n = e === "svg" ? Fe(l, t) : JSON.stringify(x(l), null, 2);
		await qe(a.output, n + "\n", s);
	}
}
if (process.argv[1] && d(u(process.argv[1])).href === import.meta.url) try {
	await Qe(process.argv.slice(2));
} catch (e) {
	console.error(e.message), process.exitCode = 1;
}
export { Ge as KIT_VERSION, p as WAVEFORM_FORMAT, ie as applyWaveformOps, ze as importVcd, Ke as inspectWaveform, Me as layoutWaveform, Be as listVcdSignals, x as parseWaveform, Ie as renderWaveformLayoutSvg, Fe as renderWaveformSvg, E as snapWaveformTime, T as validateWaveform, w as waveformProblems };
