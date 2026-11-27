/* waveform-agent-kit-b6422026e5aae5c7498e */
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
		"markers"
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
			"label"
		], n);
		let r = v(e.id, `${n}.id`);
		i.has(r) && m(`${n}.id`, "duplicate marker id"), i.add(r);
		let a = { id: r };
		return e.t === void 0 ? (a.from = g(e.from, `${n}.from`), a.to = g(e.to, `${n}.to`), a.to <= a.from && m(n, "span to must exceed from")) : ((e.from !== void 0 || e.to !== void 0) && m(n, "choose t or from/to"), a.t = g(e.t, `${n}.t`)), e.label !== void 0 && (a.label = _(e.label, `${n}.label`)), a;
	}));
	let a = S(t);
	for (let [e, n] of (t.links ?? []).entries()) for (let t of ["from", "to"]) {
		let r = a.get(n[t]);
		r && !r.transition && m(`links[${e}].${t}`, "must reference a value-changing edge after time 0");
	}
	return t;
}
function S(e) {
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
function C(e) {
	let t = x(e), n = S(t), r = [];
	function i(e, t, n) {
		r.push({
			path: e,
			code: t,
			message: n
		});
	}
	return t.signals.forEach((e, n) => e.changes.forEach((e, r) => {
		e[0] > t.length && i(`signals[${n}].changes[${r}]`, "BEYOND_LENGTH", "change exceeds length");
	})), (t.links ?? []).forEach((e, t) => {
		for (let r of ["from", "to"]) n.has(e[r]) || i(`links[${t}].${r}`, "MISSING_EDGE", `missing edge ${e[r]}`);
		n.has(e.from) && n.has(e.to) && e.delay !== void 0 && n.get(e.to).change[0] - n.get(e.from).change[0] !== e.delay && i(`links[${t}].delay`, "DELAY_MISMATCH", "stored edge distance disagrees with delay");
	}), (t.markers ?? []).forEach((e, n) => {
		(e.t ?? e.to) > t.length && i(`markers[${n}]`, "BEYOND_LENGTH", "marker exceeds length");
	}), r;
}
function w(e) {
	return x(e), { ok: !0 };
}
function T(e, t, n = "tick") {
	Number.isFinite(t) || m("time", "expected a finite coordinate");
	let r = g(e?.length, "length", 1), i = Math.max(0, Math.min(r, t));
	if (n === "tick") return Math.round(i);
	n !== "bit" && m("level", "expected tick or bit");
	let a = g(e.grid?.ticksPerBit, "grid.ticksPerBit", 1), o = g(e.grid?.offset ?? 0, "grid.offset");
	return o > r && m("grid.offset", "no bit boundary within length"), o + Math.max(0, Math.min(Math.floor((r - o) / a), Math.round((i - o) / a))) * a;
}
// src/lib/blockchart/edit-diff.js
var E = (e) => typeof e == "object" && !!e && !Array.isArray(e);
function D(e, t) {
	if (e === t) return !0;
	if (Array.isArray(e)) return Array.isArray(t) && e.length === t.length && e.every((e, n) => D(e, t[n]));
	if (!E(e) || !E(t)) return !1;
	let n = Object.keys(e);
	return n.length === Object.keys(t).length && n.every((n) => Object.hasOwn(t, n) && D(e[n], t[n]));
}
function O(e, t) {
	let n = [];
	function r(e, t, i, a) {
		if (e !== t) {
			if (Array.isArray(e) && Array.isArray(t)) {
				if (e.length === t.length) {
					e.forEach((e, n) => r(e, t[n], i + "/" + n, a));
					return;
				}
				let o = 0, s = e.length, c = t.length;
				for (; o < s && o < c && D(e[o], t[o]);) o++;
				for (; s > o && c > o && D(e[s - 1], t[c - 1]);) s--, c--;
				n.push({
					...a,
					path: i,
					index: o,
					removed: e.slice(o, s),
					added: t.slice(o, c)
				});
			} else if (E(e) && E(t)) {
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
// src/lib/waveform/edit.js
function k(e, t) {
	let n = e.signals.find((e) => e.id === t);
	if (!n) throw Error("Unknown signal: " + t);
	return n;
}
function A(e, t) {
	if (t.edgeId !== void 0) {
		if (t.signalId !== void 0 || t.t !== void 0) throw Error("Choose edgeId or signalId/t");
		let n = S(e).get(t.edgeId);
		if (!n) throw Error("Unknown edge: " + t.edgeId);
		return n.change;
	}
	g(t.t, "t");
	let n = k(e, t.signalId).changes.find((e) => e[0] === t.t);
	if (!n) throw Error(`Unknown change: ${t.signalId} at ${t.t}`);
	return n;
}
function j(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e.links ?? []) n.locked && (t.has(n.from) || t.set(n.from, []), t.get(n.from).push(n));
	return t;
}
function M(e, t, n) {
	if (!n.size) return;
	let r = j(e), i = S(t), a = S(e), o = new Map(n), s = [...n.keys()];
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
function N(e) {
	return e.filter((t, n) => n === 0 || t[2] !== void 0 || t[1] !== e[n - 1][1]);
}
function P(e, t) {
	return e.findLast((e) => e[0] <= t)[1];
}
function F(e, t) {
	let n = new Map(t.map((e) => [e[2], e]));
	for (let t of e) if (t[2] !== void 0 && !n.has(t[2])) throw Error("Would remove named edge: " + t[2]);
	t.forEach((e, n) => {
		if (n && e[2] !== void 0 && e[1] === t[n - 1][1]) throw Error("Would erase named transition: " + e[2]);
	});
}
function I(e, t) {
	if (g(e.from, "from"), g(e.to, "to"), e.from >= e.to || e.to > t) throw Error("Expected 0 <= from < to <= length");
}
function ee(e, t) {
	let n = {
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
		setLinks: ["links"],
		setMarkers: ["markers"],
		updateDocument: ["patch"]
	};
	if (!t || !Object.hasOwn(n, t.op)) throw Error("Unknown operation: " + t?.op);
	if (Object.keys(t).some((e) => e !== "op" && !n[t.op].includes(e))) throw Error("Unknown operation field");
	if (t.followLocked !== void 0 && typeof t.followLocked != "boolean") throw Error("followLocked must be a boolean");
	if (t.includeMarkers !== void 0 && typeof t.includeMarkers != "boolean") throw Error("includeMarkers must be a boolean");
	let r = structuredClone(e), i = /* @__PURE__ */ new Map();
	switch (t.op) {
		case "moveEdge": {
			let n = A(e, t);
			if (!n[0]) throw Error("Initial value at 0 cannot be moved");
			n[0] = g(t.to, "to", 1), n[2] !== void 0 && i.set(n[2], n[0]);
			break;
		}
		case "shiftRange": {
			if (I(t, e.length), !Number.isSafeInteger(t.delta)) throw Error("delta must be an integer");
			let n = t.signalIds ?? e.signals.map((e) => e.id);
			if (!Array.isArray(n) || new Set(n).size !== n.length) throw Error("signalIds must be a list of distinct ids");
			for (let r of n) for (let n of k(e, r).changes) if (!(n[0] < t.from || n[0] >= t.to)) {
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
			if (I(t, e.length), t.to - t.from >= e.length) throw Error("Cannot delete the complete duration");
			let n = (e) => e < t.from ? e : e < t.to ? t.from : e - (t.to - t.from), r = new Set((e.links ?? []).flatMap((e) => [e.from, e.to]));
			for (let i of e.signals) {
				for (let e of i.changes) if (e[0] >= t.from && e[0] < t.to && r.has(e[2])) throw Error("Would delete referenced edge: " + e[2]);
				let e = i.changes.filter((e) => e[0] < t.from || e[0] >= t.to).map((e) => [
					n(e[0]),
					e[1],
					...e.slice(2)
				]);
				e.find((e) => e[0] === t.from) || e.push([t.from, P(i.changes, t.to)]), i.changes = N(e.sort((e, t) => e[0] - t[0]));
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
			I(t, e.length);
			let n = k(e, t.signalId), r = n.changes;
			b(t.value, n.width, "value");
			let i = r.filter((e) => e[0] < t.from || e[0] >= t.to);
			i.push([
				t.from,
				t.value,
				...r.find((e) => e[0] === t.from)?.slice(2) ?? []
			]), t.to < e.length && !i.some((e) => e[0] === t.to) && i.push([t.to, P(r, t.to)]), n.changes = N(i.sort((e, t) => e[0] - t[0])), F(r, n.changes);
			break;
		}
		case "encodeBits": {
			if (!e.grid) throw Error("Bit encoding requires grid");
			let n = k(e, t.signalId), { ticksPerBit: r, offset: i } = e.grid;
			if (n.width !== 1 || !Array.isArray(t.bits) || !t.bits.length || t.bits.some((e) => e !== 0 && e !== 1)) throw Error("Expected a bit lane and binary bits");
			for (let e of ["zeroHigh", "oneHigh"]) if (g(t[e], e), t[e] > r) throw Error(e + " must not exceed ticksPerBit");
			if (i + t.bits.length * r > e.length) throw Error("Encoded bits exceed length");
			let a = [[0, 0]];
			t.bits.forEach((e, n) => {
				let o = i + n * r, s = e ? t.oneHigh : t.zeroHigh;
				o ? a.push([o, +!!s]) : a[0][1] = +!!s, s && s < r && a.push([o + s, 0]);
			}), a.push([i + t.bits.length * r, 0]);
			let o = N(a);
			for (let e of o) {
				let t = n.changes.find((t) => t[0] === e[0]);
				t?.[2] !== void 0 && e.push(t[2]);
			}
			F(n.changes, o), n.changes = o;
			break;
		}
		case "nameEdge": {
			let n = A(e, t);
			n[2] = t.name;
			break;
		}
		case "followLocked": {
			let n = (e.links ?? []).filter((e) => e.locked), r = j(e), a = S(e), o = [...new Set(n.map((e) => e.from))], s = new Set(n.map((e) => e.to)), c = /* @__PURE__ */ new Set(), l = t.edgeId === void 0 ? [...o.filter((e) => !s.has(e)), ...o] : [t.edgeId];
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
		case "setLinkDescription": {
			if (!Object.hasOwn(t, "description") || t.description !== null && typeof t.description != "string") throw Error("description must be text or null to remove");
			let n = t.op === "setSignalDescription" ? [k(e, t.signalId)] : (e.links ?? []).filter((e) => e.from === t.from && e.to === t.to);
			if (!n.length) throw Error(`Unknown link: ${t.from} -> ${t.to}`);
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
	t.followLocked !== !1 && M(e, r, i);
}
function te(e, t, { allowProblems: n = !1 } = {}) {
	let r = x(e);
	Array.isArray(t) || m("operations", "expected a list"), typeof n != "boolean" && m("allowProblems", "expected a boolean");
	for (let [e, n] of t.entries()) try {
		ee(r, structuredClone(n)), r = x(r);
	} catch (t) {
		throw Object.assign(Error(`ops[${e}] ${n?.op}: ${t.message}`, { cause: t }), { path: t.path ?? `ops[${e}]` });
	}
	let i = x(r), a = C(i);
	return !n && a.length && m(a[0].path, a[0].message), {
		document: i,
		diff: O(e, i),
		problems: a
	};
}
// src/lib/shared/svg.js
var L = (e) => String(e).replace(/[&<>"']/g, (e) => ({
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	"\"": "&quot;",
	"'": "&apos;"
})[e]), ne = Object.freeze({
	color: "#000000",
	fontSize: 12,
	backgroundColor: "#00000000",
	padding: 0,
	opacity: 1,
	backgroundOpacity: 1,
	hidden: !1
}), re = (e) => e.replace(/\r\n/g, "\n").split("\n");
function R(e, t = ne) {
	if (t.hidden) return {
		width: 0,
		height: 0
	};
	let n = re(e);
	return {
		width: Math.max(...n.map((e) => Array.from(e).reduce((e, t) => e + (t.codePointAt(0) <= 127 ? 8 : 16), 0))) * t.fontSize / 12,
		height: n.length * t.fontSize * 1.5
	};
}
// src/lib/waveform/arc-layout.js
function z(e, t, n, r, i, a, o = () => 0, s = 0) {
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
function ie(e, t, n, r) {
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
function ae(e, t, n, r, i) {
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
var B = (e, t, n, r) => ({
	x: e,
	y: t,
	width: n,
	height: r
}), V = (e) => {
	let t = e.map((e) => e.x), n = e.map((e) => e.y);
	return B(Math.min(...t), Math.min(...n), Math.max(...t) - Math.min(...t), Math.max(...n) - Math.min(...n));
}, H = (e, t, n = 4) => e.x + e.width + n > t.x && t.x + t.width + n > e.x && e.y + e.height + n > t.y && t.y + t.height + n > e.y, U = (e, t) => ({
	x: (e.x + t.x) / 2,
	y: (e.y + t.y) / 2
});
function W(e, t = 6) {
	if (!t) return [V(e)];
	let [n, r, i, a] = e, o = U(n, r), s = U(r, i), c = U(i, a), l = U(o, s), u = U(s, c), d = U(l, u);
	return [...W([
		n,
		o,
		l,
		d
	], t - 1), ...W([
		d,
		u,
		c,
		a
	], t - 1)];
}
var G = (e) => B(e.x, e.y - 12, e.width, e.height ?? 16), K = (e) => B(Math.min(e.x1, e.x2), e.y - 10, Math.abs(e.x2 - e.x1), 14);
function oe(e, t, n) {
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
function se(e, t, n, r = !1) {
	let i = e.some((e) => e.route === "arc"), a = !r && i, o = e.map((e) => ({
		bounds: V(e.points),
		boxes: e.pathKind === "polyline" ? e.points.slice(1).map((t, n) => V([t, e.points[n]])) : (e.curves ?? [e.points]).flatMap((e) => W(e))
	})), s = e.map((e) => V(e.arrow.points)), c = e.filter((e) => e.route === "rail").flatMap((e) => e.dimension ? [K(e.dimension)] : []);
	for (let r of e) {
		if (r.route === "rail" || !r.label && !r.dimension) continue;
		let e = t[r.gutter], l = r.label?.width ?? 0, u = o.filter((t) => t.bounds.y + t.bounds.height >= e.top - 4 && t.bounds.y <= e.bottom + 4).flatMap((e) => e.boxes), d = r.samples.map((e) => e.x), f = Math.min(...d), p = Math.max(...d), m = Math.max(n + 3, (f + p - l) / 2), h = Math.max(p, r.from.x, r.to.x) + 4, g = Math.max(n + 3, f - l - 4), _;
		for (let t of r.route === "arc" ? [
			"center",
			"left",
			"right",
			"shift"
		] : [
			"center",
			"right",
			"left",
			"shift"
		]) {
			for (let n = r.annotationRow ?? 0; n < e.trackCount && !_; n++) for (let o of [
				"above",
				"below",
				...n === e.trackCount - 1 ? ["bottom"] : []
			]) {
				let l = o !== "above", d = e.top + n * 36, v = r.label ? {
					...r.label,
					x: t === "center" ? m : t === "left" ? g : h,
					y: o === "bottom" ? e.bottom - 5 - (r.label.height ?? 16) + 16 : d + (l ? 30 : 14)
				} : void 0, y = r.dimension ? {
					...r.dimension,
					y: d + (l ? 10 : 36 + (r.label?.height ?? 16) - 16)
				} : void 0;
				if (v && (v.y - 12 < e.top || v.y + 4 + (v.height ?? 16) - 16 > e.bottom - 1)) continue;
				let b = y ? K(y) : void 0;
				if (b && c.some((e) => H(b, e))) continue;
				if (v && t === "shift" && i) {
					let e = G(v), t = [...[...u, ...s].map((e) => ({
						b: e,
						gap: 2
					})), ...[...c, ...b ? [b] : []].map((e) => ({
						b: e,
						gap: 4
					}))].filter(({ b: t, gap: n }) => e.y + e.height + n > t.y && t.y + t.height + n > e.y).sort((e, t) => e.b.x - t.b.x);
					for (let { b: e, gap: n } of t) H(G(v), e, n) && (v.x = e.x + e.width + n + .01);
				}
				if (v && t === "shift" && !i) {
					let e = G(v), t = [
						...u,
						...s,
						...c,
						...b ? [b] : []
					].filter((t) => e.y + e.height + 4 > t.y && t.y + t.height + 4 > e.y).sort((e, t) => e.x - t.x);
					for (let e of t) H(G(v), e) && (v.x = e.x + e.width + 8);
				}
				let x = v ? G(v) : void 0;
				if (!(a && x && Math.max(0, x.x - p, f - x.x - x.width) > 16) && !(x && [...u, ...s].some((e) => H(x, e, 2)) || x && [...c, ...b ? [b] : []].some((e) => H(x, e)))) {
					_ = {
						label: v,
						dimension: y,
						row: n,
						placement: t
					};
					break;
				}
			}
			if (_) break;
		}
		if (!_) return r.gutter;
		if (r.label = _.label, r.dimension = _.dimension, r.row = _.row, r.labelPlacement = _.placement, _.label) {
			let e = Math.max(0, _.label.x - p, f - _.label.x - _.label.width);
			e > 16 && (r.labelClearance = {
				reason: "no-nearby-space",
				gap: e
			}), c.push(G(_.label));
		}
		_.dimension && c.push(K(_.dimension));
	}
}
// src/lib/waveform/link-layout.js
var q = 36;
function ce(e, t, n, r, i) {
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
function le(e) {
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
var J = (e) => R(e.replace(/\s/g, " ")).width;
function ue(e, t) {
	let n = e.delay === void 0 ? "" : `${e.delay} ${/^\d/.test(t.timescale) ? "× " : ""}${t.timescale}`;
	return [e.label, n].filter((e) => e !== void 0 && e !== "").join(" · ");
}
function de(e, t) {
	let n = [], r = "";
	for (let i of e.split(/\s+/)) {
		r && J(r + " " + i) > t && (n.push(r), r = "");
		for (let e of i) J(r + e) > t && r && (n.push(r), r = ""), r += e;
		r += " ";
	}
	return r.trim() && n.push(r.trimEnd()), n.map((e) => e.trimEnd());
}
function fe(e, { from: t, to: n, left: r, right: i, top: a, laneHeight: o, pixelsPerTick: s, linkRoute: c }) {
	let l = /* @__PURE__ */ new Map();
	e.signals.forEach((e, r) => e.changes.forEach(([i, , a], o) => {
		o && a && i >= t && i <= n && l.set(a, {
			signalIndex: r,
			signalId: e.id,
			t: i
		});
	}));
	let u = (e) => r + (e - t) * s, d = Array(e.signals.length ? Math.max(1, e.signals.length - 1) : 0).fill(0), f = [], p = [];
	for (let [t, n] of (e.links ?? []).entries()) {
		let a = l.get(n.from), o = l.get(n.to);
		if (!a || !o) continue;
		let s = Math.abs(a.signalIndex - o.signalIndex), m = a.signalIndex < o.signalIndex ? o.signalIndex - 1 : Math.min(o.signalIndex, Math.max(0, e.signals.length - 2)), h = ce(u(a.t), u(o.t), d[m], r, i), g = s === 1 && h && d[m] < 8, _ = c === "rail" ? "rail" : g ? "local" : "arc", v;
		if (_ === "arc") {
			let e = p.filter((e) => [e.a.t, e.b.t].some((e) => e === a.t || e === o.t)).map((e) => e.bow.sideX);
			v = z(u(a.t), u(o.t), s, e, r, i), v ? (m = s ? Math.floor((a.signalIndex + o.signalIndex - 1) / 2) : m, p.push({
				a,
				b: o,
				bow: v
			})) : _ = "rail";
		}
		let y = _ === "rail" ? c === "rail" ? "forced" : "arc-no-space" : void 0, b = _ === "rail" ? void 0 : d[m]++;
		f.push({
			index: t,
			link: n,
			route: _,
			reason: _ === "rail" ? y : void 0,
			gutter: m,
			track: b,
			a,
			b: o,
			controls: h,
			bow: v,
			labelText: ue(n, e),
			labelWidth: J(ue(n, e))
		});
	}
	for (let e of f) if (e.route === "local" && e.labelText) {
		if (new Set(f.filter((t) => t.route === "local" && t.labelText && t.gutter === e.gutter && t.link.to === e.link.to).map((e) => e.link.from)).size < 3) continue;
		let t = z(u(e.a.t), u(e.b.t), 1, [], r, i, void 0, Math.min(144, e.labelWidth) + 12);
		t && (e.dense = !0, e.bow = t, e.reason = "annotation-space");
	}
	for (let e of f) e.dense && (e.route = "arc");
	if (f.some((e) => e.route === "arc")) for (let e of f) e.route !== "rail" && e.labelWidth > 144 && (e.lines = de(e.labelText, 144), e.labelWidth = Math.max(...e.lines.map(J)), e.labelHeight = 16 + (e.lines.length - 1) * 14);
	let h = oe(f, d.length, u);
	for (let e of f) e.route === "arc" && e.a.signalIndex === e.b.signalIndex && (h[e.gutter] = Math.max(1, h[e.gutter]));
	let g = [...h];
	function _(s = !1) {
		let c = h.map((e) => e ? 16 + e * q : 0), l = [];
		e.signals.forEach((e, t) => {
			l.push(t ? l[t - 1] + o + Math.max(0, c[t - 1] - (o - 24)) : a + o / 2);
		});
		let p = l.length ? l.at(-1) + o / 2 : a;
		l.length === 1 && d[0] && (p = Math.max(p, l[0] + 24 + c[0]));
		let m = c.map((e, t) => ({
			index: t,
			trackCount: h[t],
			linkCount: d[t],
			top: (l[t] ?? a) + 12,
			bottom: l[t + 1] === void 0 ? p : l[t + 1] - 12
		})), g = e.signals.map((e, r) => ({
			index: r,
			y: l[r],
			xs: e.changes.filter((e, r) => r && e[0] >= t && e[0] <= n).map((e) => u(e[0]))
		})), _ = [];
		if (e.grid) {
			let { offset: r, ticksPerBit: i } = e.grid;
			for (let e = r + Math.max(0, Math.ceil((t - r) / i)) * i; e <= n; e += i) _.push(u(e));
		}
		let v = m.filter((e) => f.filter((t) => t.dense && t.gutter === e.index && t.labelText).length > 1).map((e) => {
			let t = f.filter((t) => t.dense && t.gutter === e.index && t.labelText);
			return {
				...e,
				left: Math.min(...t.flatMap((e) => [u(e.a.t), u(e.b.t)])),
				right: Math.max(...t.map((e) => Math.max(u(e.a.t), u(e.b.t)) + e.labelWidth + 8))
			};
		}), y = [], b = 0, x = 0, S = f.map((e) => {
			let { link: t, route: n } = e, a = {
				...e.a,
				x: u(e.a.t),
				y: l[e.a.signalIndex]
			}, o = {
				...e.b,
				x: u(e.b.t),
				y: l[e.b.signalIndex]
			}, s, c, d, h, S, C = e.labelText, w = e.labelWidth;
			if (n === "local") {
				d = m[e.gutter].top + 26 + e.track * q;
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
				d = m[e.gutter].top + 26 + e.track * q;
				let t = a.signalIndex === o.signalIndex ? [Math.min(a.y, m[e.gutter].top), Math.max(a.y, m[e.gutter].bottom)] : [Math.min(a.y, o.y) + 6, Math.max(a.y, o.y) - 6], n = y.filter((e) => [e.a.t, e.b.t].some((e) => e === a.t || e === o.t) || t[0] < e.extent[1] && e.extent[0] < t[1]).map((e) => e.bow.sideX), l = v.filter((e) => e.index > Math.min(a.signalIndex, o.signalIndex) && e.index + 1 < Math.max(a.signalIndex, o.signalIndex));
				if (a.signalIndex === o.signalIndex) for (let t of f) {
					if (t.route !== "local" || t.gutter !== e.gutter || !t.labelText) continue;
					let n = Math.max(u(t.a.t), u(t.b.t)) + 4 + (t.a.t === t.b.t ? .75 * (16 + t.track * 8) : 0);
					l.push({
						left: n,
						right: n + t.labelWidth + 8,
						top: m[e.gutter].top,
						bottom: m[e.gutter].bottom
					});
				}
				S = z(a.x, o.x, Math.abs(a.signalIndex - o.signalIndex), n, r, i, ae(a, o, g, l, _), e.dense ? e.labelWidth + 12 : 0) ?? e.bow, y.push({
					a,
					b: o,
					bow: S,
					extent: t
				}), c = ie(a, o, S, m[e.gutter]), s = c.flatMap((e, t) => t ? e.slice(1) : e);
			} else {
				let e = i + 16 + b++ * 10, n = a.y + 16, r = o.y + (o.y <= a.y ? 16 : -16);
				s = [
					{
						x: a.x,
						y: a.y
					},
					{
						x: a.x,
						y: n
					},
					{
						x: e,
						y: n
					},
					{
						x: e,
						y: r
					},
					{
						x: o.x,
						y: r
					},
					{
						x: o.x,
						y: o.y
					}
				], t.delay === void 0 ? (d = (n + r) / 2 + 8, h = e + 3) : d = p + 26 + x++ * q;
			}
			let T = t.delay === void 0 ? void 0 : {
				x1: a.x,
				x2: o.x,
				y: d + 10,
				delay: t.delay
			}, E = C ? {
				text: C,
				width: w,
				...e.lines ? {
					lines: e.lines,
					height: e.labelHeight
				} : {},
				x: h ?? (Math.abs(a.x - o.x) >= w + 8 ? (a.x + o.x - w) / 2 : Math.max(a.x, o.x) + 8),
				y: d - 8
			} : void 0, D = n === "local" ? {
				x: e.controls.arrowX,
				y: 0
			} : n === "arc" ? {
				x: -S.side,
				y: 0
			} : {
				x: 0,
				y: Math.sign(o.y - s.at(-2).y)
			}, O = {
				x: o.x,
				y: o.y
			}, k = {
				x: O.x - D.x * 9,
				y: O.y - D.y * 9
			}, A = {
				tip: O,
				direction: D,
				points: [
					O,
					{
						x: k.x - D.y * 4.5,
						y: k.y + D.x * 4.5
					},
					{
						x: k.x + D.y * 4.5,
						y: k.y - D.x * 4.5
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
					bow: S
				} : {},
				samples: n === "rail" ? s.map((e) => ({ ...e })) : c ? c.flatMap((e, t) => le(e).slice(+!!t)) : le(s),
				arrow: A,
				label: E,
				dimension: T
			};
		}), C = se(S, m, r, s);
		if (C !== void 0) return { failed: C };
		let w = S.filter((e) => e.route !== "rail" && e.label).map((e) => e.label);
		for (let e of S) {
			let t = e.label;
			if (!t || e.route !== "rail") continue;
			let n = t.y - 12, r = t.y + 4, i = [];
			for (let e of S) if (e.pathKind !== "polyline") {
				let t = e.points.map((e) => e.x), a = e.points.map((e) => e.y);
				Math.max(...a) >= n && Math.min(...a) <= r && i.push([Math.min(...t) - 4, Math.max(...t) + 4]);
			} else e.points.slice(1).forEach((t, a) => {
				let o = e.points[a];
				Math.max(t.y, o.y) >= n && Math.min(t.y, o.y) <= r && i.push([Math.min(t.x, o.x) - 4, Math.max(t.x, o.x) + 4]);
			});
			for (let e of w) e.y + 4 >= n && e.y - 12 <= r && i.push([e.x - 4, e.x + e.width + 4]);
			i.sort((e, t) => e[0] - t[0]);
			for (let [e, n] of i) t.x <= n && t.x + t.width >= e && (t.x = n + 8);
			w.push(t);
		}
		return {
			laneYs: l,
			laneAreaBottom: p,
			linkRoutes: S,
			gutters: m,
			footerHeight: x * q
		};
	}
	let v;
	for (let e = 0; e <= f.length && (v = _(), v.failed !== void 0); e++) h[v.failed]++;
	if (v.failed !== void 0 && (v = _(!0)), v.failed === void 0) {
		let e = h.map((e, t) => Math.max(f.some((e) => e.route === "arc") ? g[t] : 0, ...v.linkRoutes.filter((e) => e.route !== "rail" && e.gutter === t && (e.label || e.dimension)).map((e) => Math.max(e.row + 1, Math.ceil((Math.max(e.label ? e.label.y + 4 + (e.label.height ?? 16) - 16 : -Infinity, e.dimension ? e.dimension.y + 4 : -Infinity) - v.gutters[t].top - 16) / 36)))));
		if (e.some((e, t) => e < h[t])) {
			let t = [...h];
			h.splice(0, h.length, ...e);
			let n = _(v.linkRoutes.some((e) => e.labelClearance));
			n.failed === void 0 ? v = n : h.splice(0, h.length, ...t);
		}
		return v;
	}
	m("render.links", "annotation row allocation exceeded link count");
}
// src/lib/waveform/render.js
function pe(e, t = {}) {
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
	let n = t.linkRoute ?? "auto";
	[
		"auto",
		"local",
		"rail"
	].includes(n) || m("options.linkRoute", "expected auto, local or rail");
	let r = x(e), i = g(t.from ?? 0, "options.from"), a = g(t.to ?? r.length, "options.to");
	(i >= a || a > r.length) && m("options.to", "expected from < to <= length");
	let o = t.pixelsPerTick ?? 24, s = t.laneHeight ?? 56, c = t.labelWidth ?? 160;
	for (let [e, t] of Object.entries({
		pixelsPerTick: o,
		laneHeight: s,
		labelWidth: c
	})) (!Number.isFinite(t) || t <= 0) && m(`options.${e}`, "expected a positive finite number");
	(s < 40 || c < 40) && m("options", "laneHeight and labelWidth must be at least 40");
	let l = g(t.tickStep ?? 1, "options.tickStep", 1);
	(Math.max(0, Math.floor(a / l) - Math.ceil(i / l) + 1) + (r.grid ? Math.max(0, Math.floor((a - r.grid.offset) / r.grid.ticksPerBit) - Math.max(0, Math.ceil((i - r.grid.offset) / r.grid.ticksPerBit)) + 1) : 0) > 1e4 || r.signals.length > 512 || (r.links?.length ?? 0) > 512 || (r.markers?.length ?? 0) > 2048) && m("render", "display limit exceeded; use a shorter time window or larger tickStep");
	let u = c, d = u + (a - i) * o, f = fe(r, {
		from: i,
		to: a,
		left: u,
		right: d,
		top: 64,
		laneHeight: s,
		pixelsPerTick: o,
		linkRoute: n
	}), p = Math.max(0, ...(r.markers ?? []).map((e) => R((e.label ?? "").replace(/\s/g, " ")).width)), _ = Math.max(f.linkRoutes.some((e) => e.route === "arc") ? Math.max(d + 32, ...(r.markers ?? []).filter((e) => e.label !== void 0 && (e.t ?? e.to) >= i && (e.t ?? e.from) <= a).map((e) => u + (Math.max(e.t ?? e.from, i) - i) * o + R(e.label.replace(/\s/g, " ")).width + 19)) : d + Math.max(32, p) + 16, 24 + R(r.title).width, ...f.linkRoutes.map((e) => e.label ? e.label.x + e.label.width + 16 : Math.max(...e.points.map((e) => e.x)) + 16)), v = f.laneAreaBottom + f.footerHeight + 32, y = v - 16, b = (e) => u + (e - i) * o, S = r.signals.map((e, t) => {
		let n = f.laneYs[t], o = e.changes.flatMap((t, n) => {
			let o = Math.max(i, t[0]), s = Math.min(a, e.changes[n + 1]?.[0] ?? r.length);
			return o < s ? [{
				from: o,
				to: s,
				value: t[1],
				x1: b(o),
				x2: b(s)
			}] : [];
		}), s = e.changes.flatMap((e, t) => t && e[0] >= i && e[0] <= a ? [{
			t: e[0],
			id: e[2],
			x: b(e[0])
		}] : []);
		return {
			...e,
			y: n,
			segments: o,
			edges: s
		};
	});
	S.reduce((e, t) => e + t.segments.length + t.edges.length, 0) > 5e4 && m("render", "visible change limit exceeded; use a smaller time window");
	let C = [], w = (r.markers ?? []).filter((e) => e.label !== void 0 && (e.t ?? e.to) >= i && (e.t ?? e.from) <= a).map((e) => ({
		id: e.id,
		x: b(Math.max(e.t ?? e.from, i)) + 3,
		width: R(e.label.replace(/\s/g, " ")).width
	})).sort((e, t) => e.x - t.x).map((e) => {
		let t = f.linkRoutes.some((e) => e.route === "arc") ? C.length : C.findIndex((t) => t + 8 <= e.x);
		return t < 0 && (t = C.length), C[t] = e.x + e.width, {
			...e,
			row: t,
			y: v - 4 + t * 20
		};
	}), T = v + Math.max(0, C.length - 1) * 20;
	return (!Number.isFinite(_) || !Number.isFinite(T) || _ > 1e7 || T > 1e7) && m("render", "SVG dimensions exceed the display limit"), {
		document: r,
		from: i,
		to: a,
		pixelsPerTick: o,
		tickStep: l,
		left: u,
		top: 64,
		right: d,
		width: _,
		height: T,
		laneHeight: s,
		lanes: S,
		lanesBottom: f.laneAreaBottom,
		plotBottom: y,
		markerLabels: w,
		linkRoutes: f.linkRoutes,
		gutters: f.gutters
	};
}
function me(e, t = {}) {
	let n = pe(e, t), r = L(t.idPrefix ?? "blockflow-waveform"), i = (e) => n.left + (e - n.from) * n.pixelsPerTick, a = (e, t, n, r = "") => `<text x="${t}" y="${n}" ${r}>${L(String(e))}</text>`, o = [
		`<svg xmlns="http://www.w3.org/2000/svg" width="${n.width}" height="${n.height}" viewBox="0 0 ${n.width} ${n.height}" font-family="monospace" font-size="12">`,
		`<rect width="${n.width}" height="${n.height}" fill="#ffffff"/>`,
		`<defs><clipPath id="${r}-lane-labels"><rect width="${n.left - 8}" height="${n.height}"/></clipPath></defs>`,
		a(n.document.title, 12, 20, "data-role=\"waveform-title\""),
		a(n.document.timescale, 12, 44)
	];
	for (let e = Math.ceil(n.from / n.tickStep) * n.tickStep; e <= n.to; e += n.tickStep) o.push(`<path data-role="tick-grid" data-t="${e}" d="M ${i(e)} ${n.top - 8} V ${n.plotBottom}" stroke="#e3e8ef"/>`, a(e, i(e), n.top - 14, "text-anchor=\"middle\""));
	if (n.document.grid) {
		let { ticksPerBit: e, offset: t } = n.document.grid;
		for (let r = Math.max(0, Math.ceil((n.from - t) / e)); t + r * e <= n.to; r++) {
			let s = t + r * e;
			o.push(`<path data-role="bit-grid" data-bit="${r}" data-t="${s}" d="M ${i(s)} 32 V ${n.plotBottom}" stroke="#8da0b8" stroke-dasharray="4 3"/>`, a(`${n.document.grid.label ?? "bit"} ${r}`, i(s) + 3, 34));
		}
	}
	n.lanes.forEach((e, t) => {
		let n = e.style?.color ?? "#2457a6";
		o.push(`<g data-signal="${L(e.id)}" data-role="waveform-lane"${e.port ? ` data-port="${L(e.port)}"` : ""}>`, a(e.scope ? `${e.scope}/${e.label}` : e.label, 12, e.description ? e.y - 4 : e.y + 4, `data-role="signal-label" clip-path="url(#${r}-lane-labels)"`)), e.description && o.push(a(e.description, 12, e.y + 12, `data-role="signal-description" font-size="10" fill="#64748b" clip-path="url(#${r}-lane-labels)"`)), e.segments.forEach((i, s) => {
			let { x1: c, x2: l, value: u, from: d, to: f } = i, p = `${r}-segment-${t}-${s}`;
			if (o.push(`<g data-role="value-segment" data-signal="${L(e.id)}" data-from="${d}" data-to="${f}">`), e.width === 1 && (u === 0 || u === 1)) o.push(`<path d="M ${c} ${e.y + (u ? -12 : 12)} H ${l}" fill="none" stroke="${n}" stroke-width="2"/>`);
			else {
				let t = Math.min(6, (l - c) / 3), r = u === "x" ? "#ffeded" : u === "z" ? "#eef0ff" : "#eef5ff";
				o.push(`<path d="M ${c} ${e.y} L ${c + t} ${e.y - 12} H ${l - t} L ${l} ${e.y} L ${l - t} ${e.y + 12} H ${c + t} Z" fill="${r}" stroke="${n}"${u === "z" ? " stroke-dasharray=\"3 3\"" : ""}/>`), o.push(`<defs><clipPath id="${p}"><rect x="${c}" y="${e.y - 12}" width="${l - c}" height="24"/></clipPath></defs>`, a(u, (c + l) / 2, e.y + 4, `text-anchor="middle" clip-path="url(#${p})" data-role="segment-value"`));
			}
			o.push("</g>");
		});
		for (let t of e.edges) o.push(`<path data-edge="${L(e.id + ":" + t.t)}"${t.id ? ` data-edge-id="${L(t.id)}"` : ""} data-signal="${L(e.id)}" data-t="${t.t}" d="M ${t.x} ${e.y - 12} V ${e.y + 12}" stroke="${n}" stroke-width="2"/>`);
		o.push("</g>");
	});
	let s = [];
	for (let e of n.linkRoutes) {
		let { link: t, points: n, label: r, dimension: i, arrow: o } = e, c = e.pathKind === "polyline" ? n.map((e, t) => `${t ? "L" : "M"} ${e.x} ${e.y}`).join(" ") : `M ${n[0].x} ${n[0].y} ${(e.curves ?? [n]).map((e) => `C ${e.slice(1).map((e) => `${e.x} ${e.y}`).join(" ")}`).join(" ")}`;
		if (s.push(`<g data-link="${L(t.from + " -> " + t.to)}" data-from-edge="${L(t.from)}" data-to-edge="${L(t.to)}" data-route="${e.route}">`), t.description !== void 0 && s.push(`<title>${L(t.description)}</title>`), e.route === "arc" && s.push(`<path data-role="link-halo" d="${c}" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" pointer-events="none"/>`), s.push(`<path data-role="link-path" d="${c}" fill="none" stroke="#c2410c" stroke-width="1.6"/>`, `<polygon data-role="link-arrow" points="${o.points.map((e) => `${e.x},${e.y}`).join(" ")}" fill="#c2410c"/>`), i) {
			let { x1: e, x2: t, y: n, delay: r } = i, a = Math.min(e, t), o = Math.max(e, t), c = Math.min(3, (o - a) / 3);
			s.push(`<g data-role="delay-dimension" data-delay="${r}" stroke="#c2410c" stroke-width="0.7" stroke-opacity="0.55" fill="none">`, `<path d="M ${e} ${n - 10} V ${n + 4} M ${t} ${n - 10} V ${n + 4} M ${a} ${n} H ${o}"/>`), c && s.push(`<path d="M ${a + c} ${n - 2} L ${a} ${n} L ${a + c} ${n + 2} M ${o - c} ${n - 2} L ${o} ${n} L ${o - c} ${n + 2}"/>`), s.push("</g>");
		}
		if (r) {
			let t = e.labelPlacement === "center" ? "middle" : e.labelPlacement === "left" ? "end" : void 0, n = r.x + (t === "middle" ? r.width / 2 : t === "end" ? r.width : 0);
			r.lines ? s.push(`<text x="${n}" y="${r.y}" data-role="link-label" fill="#c2410c"${t ? ` text-anchor="${t}"` : ""}>${r.lines.map((e, t) => `<tspan x="${n}" y="${r.y + t * 14}">${L(e)}</tspan>`).join("")}</text>`) : s.push(a(r.text, n, r.y, `data-role="link-label" fill="#c2410c"${t ? ` text-anchor="${t}"` : ""}`));
		}
		s.push("</g>");
	}
	let c = new Map(n.markerLabels.map((e) => [e.id, e]));
	for (let e of n.document.markers ?? []) {
		let t = e.t ?? e.from, r = e.t ?? e.to;
		if (r < n.from || t > n.to) continue;
		o.push(`<g data-marker="${L(e.id)}">`), e.t === void 0 ? o.push(`<rect x="${i(Math.max(t, n.from))}" y="${n.top - 4}" width="${i(Math.min(r, n.to)) - i(Math.max(t, n.from))}" height="${n.plotBottom - n.top + 4}" fill="#fef08a" fill-opacity="0.2"/>`) : o.push(`<path d="M ${i(t)} 36 V ${n.plotBottom}" stroke="#be185d" stroke-dasharray="3 3"/>`);
		let s = c.get(e.id);
		s && o.push(a(e.label, s.x, s.y, "data-role=\"marker-label\"")), o.push("</g>");
	}
	return o.push(...s), o.push("</svg>"), o.join("\n");
}
// src/lib/waveform/vcd.js
var he = {
	s: 1000000000000000n,
	ms: 1000000000000n,
	us: 1000000000n,
	ns: 1000000n,
	ps: 1000n,
	fs: 1n
};
function Y(e) {
	typeof e != "string" && m("timescale", "expected text");
	let t = /^(1|10|100)(s|ms|us|ns|ps|fs)$/.exec(e.replace(/\s+/g, ""));
	return t || m("timescale", "expected a VCD timescale such as 1ns or 10ps"), BigInt(t[1]) * he[t[2]];
}
function ge(e, t = {}) {
	return ve(e, t, !1);
}
function _e(e, t = {}) {
	return ve(e, t, !0);
}
function ve(e, t, n) {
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
			T && m("vcd", "timescale after definitions"), w = y().join(""), Y(w);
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
	let j = t.timescale ?? w, M = j === w ? 1n : Y(w), N = j === w ? 1n : Y(j);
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
// src/agent-kit/edit-file.js
function ye(e, t) {
	try {
		return JSON.parse(e.replace(/^\uFEFF/, ""));
	} catch (e) {
		throw Error(t + ": " + e.message, { cause: e });
	}
}
function be(e, t) {
	let n = t.match(/\n([ \t]+)"/)?.[1] ?? (t.includes("\n") ? 2 : void 0), r = t.includes("\r\n") ? "\r\n" : "\n";
	return (t.startsWith("﻿") ? "﻿" : "") + JSON.stringify(e, null, n).replaceAll("\n", r) + (t.endsWith("\n") ? r : "");
}
async function xe(e, r, s) {
	let l = e + ".blockflow-edit.lock", u = await t(l, "wx");
	try {
		let l = e + "." + c() + ".tmp", u = await t(l, "wx", (await a(e)).mode);
		try {
			try {
				await u.writeFile(be(s, r), "utf8");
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
// src/agent-kit/waveform-edit.js
var Se = "waveform-agent-kit-b6422026e5aae5c7498e";
function Ce(e) {
	let t = x(e);
	return {
		document: t,
		edges: t.signals.flatMap((e) => e.changes.flatMap(([t, , n], r) => n && r > 0 ? [{
			id: n,
			signalId: e.id,
			t
		}] : [])),
		problems: C(t)
	};
}
async function X(t, n, a) {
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
var Z = "Usage:\n  node waveform-edit.mjs inspect waveform.json\n  node waveform-edit.mjs check waveform.json\n  node waveform-edit.mjs apply waveform.json --ops ops.json [--allow-problems] [--write]\n  node waveform-edit.mjs export waveform.json -o out.svg [--format svg|json] [--from N --to N --tick-step N] [--link-route auto|local|rail]\n  node waveform-edit.mjs vcd-list capture.vcd [--max-bytes N --max-declarations N --max-changes N]\n  node waveform-edit.mjs import-vcd capture.vcd [-o out.json] [--signals top.clk,top.data] [--from N --to N --timescale 1ns]\n  node waveform-edit.mjs --help | --version\napply (alias: edit) previews {diff,problems}; only --write replaces a validated waveform.\n--ops - reads JSON operations from stdin. --allow-problems permits draft diagnostics.\nexport/import-vcd -o - writes only the exported data to stdout. Source files are protected.", Q = { type: "string" }, we = { type: "boolean" }, $ = {
	"max-bytes": Q,
	"max-declarations": Q,
	"max-changes": Q
}, Te = {
	inspect: {},
	check: {},
	apply: {
		ops: Q,
		write: we,
		"allow-problems": we
	},
	export: {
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
function Ee(e, t) {
	let n = {};
	for (let r of t) if (e[r] !== void 0) {
		let t = r.replace(/-([a-z])/g, (e, t) => t.toUpperCase()), i = e[r];
		if ([
			"timescale",
			"title",
			"id-prefix",
			"link-route"
		].includes(r)) n[t] = i;
		else {
			if (!/^\d+(?:\.\d+)?$/.test(i) || !Number.isFinite(Number(i))) throw Error("--" + r + ": expected a nonnegative number");
			n[t] = Number(i);
		}
	}
	return n;
}
async function De(e) {
	if (e.length === 1 && [
		"--help",
		"-h",
		"--version"
	].includes(e[0])) {
		console.log(e[0] === "--version" ? Se : Z);
		return;
	}
	let [t, ...i] = e;
	if (t === "edit" && (t = "apply"), !Object.hasOwn(Te, t)) throw Error(Z);
	let { values: a, positionals: o } = f({
		args: i,
		allowPositionals: !0,
		options: Te[t]
	});
	if (o.length !== 1) throw Error("Expected one input filename\n" + Z);
	let s = await r(o[0]), c = await n(s, "utf8");
	if (t === "vcd-list" || t === "import-vcd") {
		let e = Ee(a, [...Object.keys($), ...t === "import-vcd" ? [
			"max-signals",
			"from",
			"to",
			"timescale",
			"title"
		] : []]);
		a.signals !== void 0 && (e.signals = a.signals.split(",").map((e) => e.trim()));
		let n = t === "vcd-list" ? _e(c.replace(/^\uFEFF/, ""), e) : ge(c.replace(/^\uFEFF/, ""), e), r = JSON.stringify(n, null, 2) + "\n";
		t === "import-vcd" ? await X(a.output ?? "-", r, s) : process.stdout.write(r);
		return;
	}
	let l = ye(c, o[0]);
	if (t === "inspect" && console.log(JSON.stringify(Ce(l), null, 2)), t === "check") {
		let e = C(l);
		console.log(JSON.stringify(e, null, 2)), e.length && (process.exitCode = 1);
	}
	if (t === "apply") {
		if (!a.ops) throw Error("apply requires --ops FILE or --ops -");
		let e = "";
		if (a.ops === "-") {
			process.stdin.setEncoding("utf8");
			for await (let t of process.stdin) e += t;
		} else e = await n(a.ops, "utf8");
		let t = te(l, ye(e, a.ops), { allowProblems: a["allow-problems"] ?? !1 });
		a.write && t.diff.length && await xe(s, c, t.document), console.log(JSON.stringify({
			diff: t.diff,
			problems: t.problems
		}, null, 2));
	}
	if (t === "export") {
		if (!a.output) throw Error("export requires -o FILE or -o -");
		let e = a.format ?? "svg";
		if (!["svg", "json"].includes(e)) throw Error("Unsupported format: " + e);
		let t = Ee(a, [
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
		let n = e === "svg" ? me(l, t) : JSON.stringify(x(l), null, 2);
		await X(a.output, n + "\n", s);
	}
}
if (process.argv[1] && d(u(process.argv[1])).href === import.meta.url) try {
	await De(process.argv.slice(2));
} catch (e) {
	console.error(e.message), process.exitCode = 1;
}
export { Se as KIT_VERSION, p as WAVEFORM_FORMAT, te as applyWaveformOps, ge as importVcd, Ce as inspectWaveform, pe as layoutWaveform, _e as listVcdSignals, x as parseWaveform, me as renderWaveformSvg, T as snapWaveformTime, w as validateWaveform, C as waveformProblems };
