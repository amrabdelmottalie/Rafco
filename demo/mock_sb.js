/* RAFCO ERP — DEMO: in-memory fake database (nothing is sent anywhere; everything is lost when the app is closed). */
(function () {
  const QA = window.__QA = window.__QA || { log: [], errors: [], rpc: {}, writes: [], unknownTables: {} };
  const SEED = window.__SEED_OBJ;                           // set by demo.js after decrypting seed.enc
  // edge functions / storage calls never leave the phone in the demo
  const _f = window.fetch.bind(window);
  window.fetch = (u, o) => { const s = String(u && u.url || u); if (/\/functions\/v1\/|\/storage\/v1\//.test(s)) return Promise.resolve(new Response(s.includes('fleet-gps') ? '{"devices":[],"ok":true}' : '{}', { status: 200, headers: { 'content-type': 'application/json' } })); return _f(u, o); };
  const DB = SEED.tables, FKS = SEED.fks;
  const UID = SEED.uid;
  let idSeq = 900000000;
  const clone = o => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const N = v => Number(v) || 0, by = (a, k) => { const m = new Map(); for (const r of a) m.set(String(r[k]), r); return m; };
  const VIEWS = {
    v_movements: () => { const pj = by(DB.projects || [], 'project_no'); return (DB.movements || []).map(m => ({ ...m, project_name: pj.get(String(m.project_no))?.name || null, total_in_value: N(m.price) * N(m.qty_in), total_out_value: N(m.price) * N(m.qty_out), total_wt: N(m.unit_wt) * (N(m.qty_in) + N(m.qty_out) + N(m.qty_ret)) })); },
    v_people: () => (DB.employees || []).map(e => ({ ...e, day_rate: e.emp_type === 'daily' ? e.day_rate : null })),
    v_po_lines: () => (DB.po_lines || []).map(l => ({ ...l, received: (DB.movements || []).filter(m => loose(m.po_line_id, l.id)).reduce((s, m) => s + N(m.qty_in), 0), amount: N(l.qty) * N(l.unit_price) })),
    v_pos: () => { const s = by(DB.suppliers || [], 'id'), pj = by(DB.projects || [], 'project_no'), L = VIEWS.v_po_lines();
      return (DB.purchase_orders || []).map(p => { const ls = L.filter(l => loose(l.po_id, p.id)); const amount = ls.reduce((a, l) => a + l.amount, 0), qty = ls.reduce((a, l) => a + N(l.qty), 0), rec = ls.reduce((a, l) => a + l.received, 0);
        return { ...p, supplier_name: s.get(String(p.supplier_id))?.name || null, project_name: pj.get(String(p.project_no))?.name || null, gross: amount, subtotal: amount - N(p.discount), total: (amount - N(p.discount)) * (1 + N(p.vat_pct) / 100), ordered_qty: qty, received_qty: rec, line_count: ls.length, weight_kg: ls.reduce((a, l) => a + N(l.unit_wt) * N(l.qty), 0),
          delivery: ['draft', 'cancelled'].includes(p.status) ? p.status : qty > 0 && rec >= qty ? 'received' : rec > 0 ? 'partial' : p.status }; }); },
    v_pr_status: () => { const pj = by(DB.projects || [], 'project_no'), M = DB.movements || [];
      return (DB.pr_lines || []).map(p => { const r = M.filter(m => m.project_no === p.project_no && m.code === p.code && m.pr_no === p.pr_no); const rec = r.reduce((a, m) => a + N(m.qty_in), 0); const received = p.received_manual ?? rec;
        return { ...p, project_name: pj.get(String(p.project_no))?.name || null, received_moves: rec, received, remain: p.closed ? 0 : N(p.ordered) - N(received), issued: r.reduce((a, m) => a + N(m.qty_out), 0), returned: 0, price: null, total_wt: N(p.unit_wt) * N(p.ordered) }; }); },
    v_projects: () => { const c = by(DB.clients || [], 'id'), r = by(DB.rfqs || [], 'id');
      return (DB.projects || []).map(p => { const st = {}; for (const o of (DB.project_orders || []).filter(o => o.project_no === p.project_no && o.status !== 'cancelled')) { const cur = st[o.stage]; st[o.stage] = o.status === 'started' || cur === 'started' ? 'started' : (o.status === 'done' && (cur === undefined || cur === 'done')) ? 'done' : 'issued'; }
        return { project_no: p.project_no, name: p.name, created_at: p.created_at, client_id: p.client_id, rfq_id: p.rfq_id, contract_value: p.contract_value, pm_name: p.pm_name, status: p.status, location: p.location, start_date: p.start_date, client_name: c.get(String(p.client_id))?.name || null, job_no: r.get(String(p.rfq_id))?.job_no || null, charter: r.get(String(p.rfq_id))?.charter || null, stages: Object.keys(st).length ? st : null }; }); },
    v_rfqs: () => { const c = by(DB.clients || [], 'id');
      return (DB.rfqs || []).map(r => { const q = (DB.quotations || []).filter(x => loose(x.rfq_id, r.id)).sort((a, b) => N(b.rev) - N(a.rev))[0] || {}; const d = (DB.quote_docs || []).filter(x => loose(x.rfq_id, r.id)).sort((a, b) => N(b.rev) - N(a.rev))[0] || {}; const el = (DB.est_lines || []).filter(x => loose(x.rfq_id, r.id));
        return { ...r, client_name: c.get(String(r.client_id))?.name || null, last_rev: q.rev ?? null, last_total: q.total ?? null, last_quote_date: q.quote_date ?? null, last_quote_status: q.status ?? null, est_cost: el.reduce((a, l) => a + N(l.qty) * N(l.unit_cost), 0), est_price: null, est_weight_kg: el.reduce((a, l) => a + N(l.weight_kg), 0), doc_rev: d.rev ?? null, doc_total: d.total ?? null, doc_status: d.status ?? null, doc_pdf: d.pdf_path ?? null, doc_released: d.released_at ?? null, est_count: 0, est_tons: 0, est_grand: 0, est_proposed: 0 }; }); },
    v_spare_stock: () => (DB.spare_parts || []).map(p => { const ms = (DB.spare_moves || []).filter(m => loose(m.part_id, p.id)); return { ...p, balance: ms.reduce((a, m) => a + (m.kind === 'issue' ? -N(m.qty) : N(m.qty)), 0), qty_in: ms.filter(m => m.kind === 'in').reduce((a, m) => a + N(m.qty), 0), qty_out: ms.filter(m => m.kind === 'issue').reduce((a, m) => a + N(m.qty), 0) }; }),
    v_stock: () => { const g = new Map(); for (const m of (DB.movements || []).slice().sort((a, b) => N(a.id) - N(b.id))) { if (!m.code) continue; let f = g.get(m.code); if (!f) g.set(m.code, f = { code: m.code, descr: m.descr, type: m.type, grade: m.grade, thk: m.thk, size: m.size, length: m.length, unit_wt: m.unit_wt, price: m.price, qty_in: 0, qty_out: 0, qty_ret: 0, rafco_balance: 0 });
        f.qty_in += N(m.qty_in); f.qty_out += N(m.qty_out); f.qty_ret += N(m.qty_ret); if (m.project_no === '1001') f.rafco_balance += N(m.qty_in) - N(m.qty_out); }
      return [...g.values()].map(f => ({ ...f, balance: f.qty_in - f.qty_out + f.qty_ret, project_balance: f.qty_in - f.qty_out + f.qty_ret - f.rafco_balance, balance_wt: N(f.unit_wt) * (f.qty_in - f.qty_out + f.qty_ret), rafco_value: N(f.price) * f.rafco_balance })); },
    v_users: () => (DB.profiles || []).filter(p => p.role !== 'pending').map(p => ({ id: p.id, full_name: p.full_name, role: p.role, dept: p.dept, active: p.active }))
  };
  const tbl = n => { if (VIEWS[n]) return VIEWS[n](); if (!DB[n]) { QA.unknownTables[n] = (QA.unknownTables[n] || 0) + 1; DB[n] = []; } return DB[n]; };

  const getPath = (row, path) => path.split('.').reduce((o, k) => (o == null ? undefined : Array.isArray(o) ? o.map(x => x?.[k]) : o[k]), row);
  const norm = v => (v === undefined ? null : v);
  const cmp = (a, b) => (a == null && b == null ? 0 : a == null ? -1 : b == null ? 1 : (typeof a === 'number' && typeof b === 'number') ? a - b : String(a).localeCompare(String(b)));
  const parseList = s => String(s).replace(/^\(|\)$/g, '').split(',').map(x => x.replace(/^"|"$/g, ''));
  const likeRe = (p, ci) => new RegExp('^' + String(p).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', ci ? 'is' : 's');
  const loose = (a, b) => a == b || String(a) === String(b);   // eslint-disable-line eqeqeq
  function test(row, col, op, val) {
    const raw = getPath(row, col), arr = Array.isArray(raw) && col.includes('.') ? raw : [raw];
    return arr.some(v => {
      v = norm(v);
      switch (op) {
        case 'eq': return v != null && loose(v, val);
        case 'neq': return v == null ? false : !loose(v, val);
        case 'gt': return v != null && cmp(v, val) > 0;
        case 'gte': return v != null && cmp(v, val) >= 0;
        case 'lt': return v != null && cmp(v, val) < 0;
        case 'lte': return v != null && cmp(v, val) <= 0;
        case 'in': return (Array.isArray(val) ? val : parseList(val)).some(x => loose(v, x));
        case 'is': return val === null || val === 'null' ? v == null : v === (val === 'true' || val === true);
        case 'like': return v != null && likeRe(val, false).test(String(v));
        case 'ilike': return v != null && likeRe(val, true).test(String(v));
        case 'contains': if (Array.isArray(v)) return (Array.isArray(val) ? val : [val]).every(x => v.includes(x));
          if (v && typeof v === 'object') return Object.entries(val || {}).every(([k, x]) => loose(v[k], x)); return false;
        case 'cs': return test(row, col, 'contains', val);
        default: QA.log.push('unknown op ' + op); return true;
      }
    });
  }
  function orTest(row, expr) {   // "a.eq.1,b.is.null,and(...)" (flat only)
    return String(expr).split(/,(?![^(]*\))/).some(part => {
      const m = part.match(/^([\w.]+)\.(not\.)?(\w+)\.(.*)$/); if (!m) return true;
      let v = m[4]; if (m[3] === 'in') v = parseList(v);
      const r = test(row, m[1], m[3], v); return m[2] ? !r : r;
    });
  }
  // embedding: "*, mat_requests!inner(project_no), alias:projects(name)"
  function splitTop(s) { const out = []; let d = 0, cur = ''; for (const c of s) { if (c === '(') d++; if (c === ')') d--; if (c === ',' && !d) { out.push(cur.trim()); cur = ''; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; }
  function embed(table, rows, sel) {
    if (!sel || !sel.includes('(')) return { rows, inner: [] };
    const inner = [];
    for (const part of splitTop(sel)) {
      const m = part.match(/^(?:(\w+):)?(\w+)(?:!(\w+))?\((.*)\)$/s); if (!m) continue;
      const alias = m[1] || m[2], other = m[2], hint = m[3], sub = m[4];
      let fk = FKS.find(f => f[0] === table && f[2] === other && (!hint || hint === 'inner' || hint === f[1] || hint.includes(f[1])));
      if (fk) { const o = tbl(other); for (const r of rows) { const hit = o.find(x => loose(x.id, r[fk[1]])); r[alias] = hit ? clone(embed(other, [clone(hit)], sub).rows[0]) : null; } }
      else {
        fk = FKS.find(f => f[0] === other && f[2] === table);
        if (fk) { const o = tbl(other); for (const r of rows) r[alias] = o.filter(x => loose(x[fk[1]], r.id)).map(clone); }
        else { QA.log.push(`embed? ${table} -> ${other}`); for (const r of rows) r[alias] = null; }
      }
      if (hint === 'inner') inner.push(alias);
    }
    return { rows: inner.length ? rows.filter(r => inner.every(a => r[a] != null && !(Array.isArray(r[a]) && !r[a].length))) : rows, inner };
  }

  class Q {
    constructor(table) { this.t = table; this.f = []; this.op = 'select'; this.sel = '*'; this.ord = []; this.lim = null; this.rng = null; this.one = null; this.opts = {}; this.wantRet = false; }
    select(s = '*', o = {}) { if (this.op === 'select') { this.sel = s; this.opts = o; } else this.wantRet = true; return this; }
    insert(v, o = {}) { this.op = 'insert'; this.val = v; this.io = o; return this; }
    upsert(v, o = {}) { this.op = 'upsert'; this.val = v; this.io = o; return this; }
    update(v) { this.op = 'update'; this.val = v; return this; }
    delete() { this.op = 'delete'; return this; }
    _f(col, op, val) { this.f.push(r => test(r, col, op, val)); return this; }
    eq(c, v) { return this._f(c, 'eq', v); } neq(c, v) { return this._f(c, 'neq', v); }
    gt(c, v) { return this._f(c, 'gt', v); } gte(c, v) { return this._f(c, 'gte', v); }
    lt(c, v) { return this._f(c, 'lt', v); } lte(c, v) { return this._f(c, 'lte', v); }
    in(c, v) { return this._f(c, 'in', v); } is(c, v) { return this._f(c, 'is', v); }
    like(c, v) { return this._f(c, 'like', v); } ilike(c, v) { return this._f(c, 'ilike', v); }
    contains(c, v) { return this._f(c, 'contains', v); }
    match(o) { Object.entries(o).forEach(([k, v]) => this.eq(k, v)); return this; }
    not(c, op, v) { if (op === 'in') v = parseList(v); if (op === 'is' && v === 'null') v = null; this.f.push(r => !test(r, c, op, v)); return this; }
    filter(c, op, v) { if (op === 'in') v = parseList(v); return this._f(c, op, v); }
    or(expr) { this.f.push(r => orTest(r, expr)); return this; }
    textSearch() { return this; }
    order(c, o = {}) { this.ord.push([c, o.ascending !== false, o.nullsFirst]); return this; }
    limit(n) { this.lim = n; return this; }
    range(a, b) { this.rng = [a, b]; return this; }
    single() { this.one = 'single'; return this; }
    maybeSingle() { this.one = 'maybe'; return this; }
    returns() { return this; } abortSignal() { return this; } throwOnError() { this.thr = true; return this; }
    then(res, rej) { let out; try { out = this._run(); } catch (e) { out = { data: null, error: { message: String(e.message || e) } }; } if (this.thr && out.error) return Promise.reject(out.error).then(res, rej); return Promise.resolve(out).then(res, rej); }
    catch(r) { return this.then(null, r); }
    _match(rows) { return rows.filter(r => this.f.every(fn => fn(r))); }
    _run() {
      const T = tbl(this.t);
      QA.log.push(this.op + ' ' + this.t);
      if (this.op === 'select') {
        let rows = this._match(embed(this.t, T.map(clone), this.sel).rows);
        // filters on embedded columns were already evaluated after embedding
        for (const [c, asc] of this.ord.slice().reverse()) rows.sort((a, b) => (asc ? 1 : -1) * cmp(getPath(a, c), getPath(b, c)));
        const count = rows.length;
        if (this.rng) rows = rows.slice(this.rng[0], this.rng[1] + 1);
        if (this.lim != null) rows = rows.slice(0, this.lim);
        if (this.opts.head) return { data: null, count, error: null };
        return this._shape(rows, count);
      }
      if (this.op === 'insert' || this.op === 'upsert') {
        const arr = (Array.isArray(this.val) ? this.val : [this.val]).map(clone), out = [];
        const keys = this.io?.onConflict ? this.io.onConflict.split(',') : ['id'];
        for (const v of arr) {
          if (this.op === 'upsert') { const ex = T.find(r => keys.every(k => v[k] != null && loose(r[k], v[k]))); if (ex) { Object.assign(ex, v); out.push(clone(ex)); continue; } }
          if (v.id == null) v.id = (T.length && typeof T[0].id === 'string') ? 'qa-' + (++idSeq) : ++idSeq;
          if (v.created_at == null) v.created_at = new Date().toISOString();
          T.push(v); out.push(clone(v));
        }
        QA.writes.push([this.op, this.t, out.length]);
        return this._shape(out, out.length, true);
      }
      if (this.op === 'update') {
        const hit = this._match(T); hit.forEach(r => Object.assign(r, clone(this.val)));
        if (!this.f.length) QA.log.push('UPDATE WITHOUT FILTER ' + this.t);
        QA.writes.push(['update', this.t, hit.length]);
        return this._shape(hit.map(clone), hit.length, true);
      }
      if (this.op === 'delete') {
        const hit = this._match(T); if (!this.f.length) QA.log.push('DELETE WITHOUT FILTER ' + this.t);
        for (const r of hit) T.splice(T.indexOf(r), 1);
        QA.writes.push(['delete', this.t, hit.length]);
        return this._shape(hit.map(clone), hit.length, true);
      }
    }
    _shape(rows, count, write) {
      if (write && !this.wantRet && !this.one) return { data: null, error: null, count };
      if (this.one === 'single') return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: `JSON object requested, multiple (or no) rows returned (${this.t}: ${rows.length})`, code: 'PGRST116' } };
      if (this.one === 'maybe') return rows.length > 1 ? { data: null, error: { message: 'multiple rows (' + this.t + ')' } } : { data: rows[0] || null, error: null };
      return { data: rows, error: null, count };
    }
  }

  const RPC = {
    next_move_name: () => 'QA/' + (++idSeq), next_po_no: () => 'PO-QA-' + (++idSeq), next_pr_no: () => 'PR-QA-' + (++idSeq),
    next_dn_no: () => 'DN-QA-' + (++idSeq), next_pi_no: () => 'PI-QA-' + (++idSeq), next_code: () => 'QA' + (++idSeq), next_var_pcode: () => 'VQA' + (++idSeq),
    my_role: () => SEED.role, chat_people: () => (DB.profiles || []).map(p => ({ id: p.id, name: p.full_name, role: p.role, dept: p.dept })),
    bank_balance: () => [], hour_rates: () => [], invoice_view: () => [], project_invoices: () => [], project_money: () => [], worker_days: () => []
  };
  const FN = { mail: { ok: true, settings: null, defaults: { imap_host: 'mail.qa', imap_port: 993, smtp_host: 'mail.qa', smtp_port: 465 }, messages: [], folders: [] } };
  const session = { user: { id: UID, email: 'qa@rafco.test' }, access_token: 'qa' };
  const storeFile = () => ({
    upload: async () => ({ data: { path: 'qa' }, error: null }), download: async () => ({ data: new Blob(['qa']), error: null }),
    createSignedUrl: async () => ({ data: { signedUrl: 'about:blank' }, error: null }), getPublicUrl: () => ({ data: { publicUrl: 'about:blank' } }),
    remove: async () => ({ data: [], error: null }), list: async () => ({ data: [], error: null })
  });
  const channel = () => { const c = { on: () => c, subscribe: () => c, unsubscribe: () => {} }; return c; };
  const client = {
    from: t => new Q(t),
    rpc: (n, a) => { QA.rpc[n] = (QA.rpc[n] || 0) + 1; const f = RPC[n]; const p = Promise.resolve({ data: f ? f(a) : null, error: null }); p.single = () => p; p.maybeSingle = () => p; return p; },
    auth: {
      getSession: async () => ({ data: { session }, error: null }), getUser: async () => ({ data: { user: session.user }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => ({}), signInWithPassword: async () => ({ data: { session, user: session.user } }),
      updateUser: async () => ({ data: {}, error: null }), refreshSession: async () => ({ data: { session } })
    },
    storage: { from: storeFile },
    functions: { invoke: async (n) => { QA.rpc['fn:' + n] = (QA.rpc['fn:' + n] || 0) + 1; return { data: FN[n] || {}, error: null }; } },
    channel, removeChannel: () => {}, removeAllChannels: () => {}
  };
  window.supabase = { createClient: () => client };
  window.__DB = DB;
})();
