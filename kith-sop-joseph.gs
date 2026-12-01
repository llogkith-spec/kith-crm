/* SOP-JOSEPH · kith-sop-joseph.gs · goes in the "KITH whatsapp" project =================================
   JOSEPH — SOP CHANGES BY WHATSAPP  ·  kith-sop-joseph.gs  ·  v1.0 (1 Dec 2026)
   =============================================================================
   Logan WhatsApps Joseph a pricing change in his own words, with the word SOP:
       "SOP: bonnets and rear wings 300 + VAT, every other panel 250"
   1. The Brain (sop_change) turns it into exact edits and checks each one
      against the live SOP. Nothing is saved yet.
   2. Joseph sends Logan the list:  Bonnet 300 → 300 … "Reply YES SOP to save".
   3. "YES SOP" → Joseph saves it as a new SOP version (history kept, named
      "Logan (via Joseph)"). "NO SOP" → nothing changes. Unanswered after 24 h → dropped.

   Only Logan (the director) can change the SOP this way. Everyone else who
   mentions the SOP gets the normal Joseph reply.
   SOP messages are taken BEFORE sign-offs are read, so "YES SOP" can never
   approve a quote, and a price in an SOP message can never edit one.

   Same Apps Script project as kith-manager.gs: + → Script → name it
   kith-sop-joseph → paste this. kith-manager.gs calls mgSop(R) once a minute.
   ============================================================================= */

var SOP_ROW = '__sop_joseph__';
var SOP_ASK_RE = /\b(sop|rate ?card|price ?list)\b/i;
var SOP_YES_RE = /^\s*(yes|y|yep|yeah|ok|okay|approve|approved|go|do it|save)\s*,?\s*(the\s+)?sop\b/i;
var SOP_NO_RE = /^\s*(no|n|nope|cancel|stop|leave it)\s*,?\s*(the\s+)?sop\b/i;
var SOP_TTL = 24 * 3600e3;

function mgSop(R) {
  var L = R.logan;
  if (!L || !L.wa) return;
  var hk = 'sop:' + L.wa, seen = R.handled[hk];
  if (seen == null) { R.handled[hk] = R.now; return; }            // first run: don't act on old messages
  var msgs = [].concat(R.inbox.Joseph[L.wa] || [], R.inbox.Aisha[L.wa] || [])
    .filter(function (m) { return m && !m.used && m.t > seen && m.t > R.now - 6 * 3600e3; })
    .sort(function (a, b) { return a.t - b.t; });
  var mine = msgs.filter(function (m) { return SOP_YES_RE.test(m.text) || SOP_NO_RE.test(m.text) || SOP_ASK_RE.test(m.text); });
  if (!mine.length) return;
  var state = apSafe(function () { return apGetRow(SOP_ROW).data; }, null) || {};
  mine.forEach(function (m) {
    m.used = true;                                                // nothing else (sign-offs, chases, AI reply) may take it
    R.handled[hk] = Math.max(R.handled[hk] || 0, m.t);
    var p = state.pending && R.now - state.pending.t < SOP_TTL ? state.pending : null;
    var reply;
    if (SOP_YES_RE.test(m.text)) reply = p ? mgSopSave(R, p) : '🧭 There\'s no SOP change waiting. Send me the change starting with SOP.';
    else if (SOP_NO_RE.test(m.text)) reply = p ? '🧭 OK, left the SOP as it is.' : '🧭 Nothing was waiting — the SOP is unchanged.';
    else { var r = mgSopAsk(R, m.text); reply = r.reply; state.pending = r.pending; }
    if (SOP_YES_RE.test(m.text) || SOP_NO_RE.test(m.text)) state.pending = null;
    R.sayNow(L, reply, null, 'Joseph');
    mgAct(R, 'sop', null, L.name, mgT(R) + 'SOP: "' + apOneLine(m.text, 80) + '"', null, reply, 'Joseph');
  });
  if (R.live) apSafe(function () { apCasRow(SOP_ROW, function () { return { pending: state.pending || null, at: new Date(R.now).toISOString() }; }); });
}

// Ask the Brain to turn Logan's words into checked edits. Returns the WhatsApp reply + what to keep waiting.
function mgSopAsk(R, text) {
  var instruction = String(text).replace(/^\s*(joseph|aisha)\b[\s,:.-]*/i, '').replace(/^\s*sop\b[\s,:.-]*/i, '').trim();
  if (!instruction) return { reply: '🧭 What do you want changed in the SOP? e.g. "SOP: bonnets 300 + VAT".', pending: null };
  var res = apBrain({ sop_change: { instruction: instruction } });
  if (!res.ok) return { reply: '🧭 I couldn\'t work that SOP change out just now (' + apOneLine(res.error, 80) + '). Try again in a minute, or use the SOP editor.', pending: null };
  var d = res.data || {}, ch = (d.changes || []).slice(0, 40);
  var L2 = [];
  if (!ch.length) {
    L2.push('🧭 I didn\'t find anything to change in the SOP for: "' + apOneLine(instruction, 120) + '".');
  } else {
    L2.push('🧭 SOP change — check this:');
    ch.forEach(function (c) {
      L2.push('• ' + c.label + ': ' + (c.old == null ? 'new' : c.old) + ' → ' + c.new + (c.warning && c.warning !== 'new item' ? '  ⚠ ' + c.warning : ''));
    });
  }
  if ((d.questions || []).length) L2.push('\nI need to know first:\n' + d.questions.map(function (q) { return '• ' + q; }).join('\n'));
  if ((d.not_possible || []).length) L2.push('\nNo setting for this yet:\n' + d.not_possible.map(function (q) { return '• ' + q; }).join('\n'));
  if ((d.rejected || []).length) L2.push('\nLeft out:\n' + d.rejected.slice(0, 6).map(function (x) { return '• ' + x.path + ' — ' + x.why; }).join('\n'));
  if (ch.length) L2.push('\nReply YES SOP to save it, or NO SOP to leave it.');
  return { reply: L2.join('\n'),
           pending: ch.length ? { t: R.now, base_version: d.base_version, changes: ch, instruction: apOneLine(instruction, 300) } : null };
}

// "YES SOP": save as a new SOP version — only if nobody changed the SOP since, and every old value still matches.
function mgSopSave(R, p) {
  if (!R.live) return '🧭 (test mode) I would save the SOP change now. Nothing saved.';
  var r = apSb('kith_sop_config?id=eq.current&select=data,version');
  var row = r.code < 300 && Array.isArray(r.data) ? r.data[0] : null;
  if (!row) return '🧭 I couldn\'t read the SOP to save it (' + r.code + '). Nothing changed — try again in a minute.';
  if (row.version !== p.base_version) return '🧭 The SOP was changed by someone else since I sent you that (now v' + row.version + '). Nothing saved — send me the change again.';
  var sop = row.data, bad = [];
  p.changes.forEach(function (c) {
    var o = sop;
    for (var i = 0; i < c.path.length - 1; i++) o = o == null ? null : o[c.path[i]];
    var key = c.path[c.path.length - 1];
    if (o == null || typeof o !== 'object') { bad.push(c.label); return; }
    var cur = Object.prototype.hasOwnProperty.call(o, key) ? o[key] : null;
    if (cur !== c.old) { bad.push(c.label); return; }
    o[key] = c.new;
  });
  if (bad.length) return '🧭 Some of those have changed since (' + bad.slice(0, 5).join(', ') + '). Nothing saved — send me the change again.';
  var next = row.version + 1, note = 'Asked Joseph: ' + p.instruction;
  var w = apSb('kith_sop_config?id=eq.current&version=eq.' + row.version, { method: 'patch', prefer: 'return=representation',
    body: { data: sop, version: next, updated_at: new Date().toISOString(), updated_by: 'Logan (via Joseph)', note: note.slice(0, 500) } });
  if (w.code >= 300 || !Array.isArray(w.data) || !w.data.length) return '🧭 The save didn\'t go through (' + w.code + '). Nothing changed — try again, or use the SOP editor.';
  apSafe(function () { apSb('kith_sop_history', { method: 'post', body: { version: next, data: sop, changed_by: 'Logan (via Joseph)', note: note.slice(0, 500) } }); });
  return '🧭 Saved — SOP is now v' + next + ' (' + p.changes.length + ' change' + (p.changes.length === 1 ? '' : 's') + '). Quotes and the Brain use it within a minute.';
}
