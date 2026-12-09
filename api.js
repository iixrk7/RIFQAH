/* رفقة في تركيا — طبقة البيانات
 * Supabase عند وجود الإعدادات، وإلا "وضع المعاينة" في الذاكرة بنفس القواعد.
 * كل قواعد التصويت الحقيقية تُنفَّذ على الخادم في supabase/schema.sql.
 */
(function () {
  const CFG = window.AZWA_CONFIG || {};
  const LIVE = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
  const SB_SRC = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";

  function loadScript(src) {
    return new Promise((ok, fail) => {
      const s = document.createElement("script");
      s.src = src; s.onload = ok; s.onerror = () => fail(new Error("تعذّر تحميل مكتبة Supabase"));
      document.head.appendChild(s);
    });
  }

  /* ───────────── Supabase ───────────── */
  async function makeLive() {
    await loadScript(SB_SRC);
    const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const rpc = async (fn, args) => {
      const { data, error } = await sb.rpc(fn, args);
      if (error) throw new Error(error.message);
      return data;
    };
    return {
      preview: false,
      async travelers() {
        const { data, error } = await sb.from("travelers")
          .select("id,name,title,slogan,photo,sort_order,active").eq("active", true)
          .order("sort_order").order("id");
        if (error) throw new Error(error.message);
        return data;
      },
      async state() {
        const { data, error } = await sb.from("public_state").select("*").eq("id", 1).maybeSingle();
        if (error) throw new Error(error.message);
        return data;
      },
      subscribe(cb) {
        let last = "";
        const push = (s) => { if (s && s.updated_at !== last) { last = s.updated_at; cb(s); } };
        const ch = sb.channel("public_state_changes")
          .on("postgres_changes", { event: "*", schema: "public", table: "public_state" }, (p) => push(p.new))
          .subscribe();
        const poll = () => this.state().then(push).catch(() => {});
        const t = setInterval(poll, 15000);
        document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
        return () => { clearInterval(t); sb.removeChannel(ch); };
      },
      p2: {
        async state() {
          const { data, error } = await sb.from("phase2_state").select("*").eq("id", 1).maybeSingle();
          if (error) throw new Error(error.message);
          return data;
        },
        list: (id, pin) => rpc("list_suggestions", { p_id: id ?? null, p_pin: pin ?? null }),
        add: (id, pin, p) => rpc("add_suggestion", { p_id: id, p_pin: pin, p }),
        update: (id, pin, sid, p) => rpc("update_suggestion", { p_id: id, p_pin: pin, p_sid: sid, p }),
        remove: (id, pin, sid) => rpc("delete_suggestion", { p_id: id, p_pin: pin, p_sid: sid }),
        setOwner: (id, pin, cat, owner) => rpc("amir_set_owner", { p_id: id, p_pin: pin, p_category: cat, p_owner: owner }),
        subscribe(cb) {
          let last = "";
          const push = (s) => { if (s && s.updated_at !== last) { last = s.updated_at; cb(s); } };
          const ch = sb.channel("phase2_changes")
            .on("postgres_changes", { event: "*", schema: "public", table: "phase2_state" }, (p) => push(p.new)).subscribe();
          const poll = () => this.state().then(push).catch(() => {});
          const t = setInterval(poll, 20000);
          document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
          return () => { clearInterval(t); sb.removeChannel(ch); };
        }
      },
      verify: (id, pin) => rpc("verify_traveler", { p_id: id, p_pin: pin }),
      vote: (id, pin, cand) => rpc("cast_vote", { p_voter: id, p_pin: pin, p_candidate: cand }),
      admin: {
        login: (pw) => rpc("admin_login", { p_pw: pw }),
        overview: (pw) => rpc("admin_overview", { p_pw: pw }),
        saveTraveler: (pw, t) => rpc("admin_save_traveler", { p_pw: pw, p: t }),
        deleteTraveler: (pw, id) => rpc("admin_delete_traveler", { p_pw: pw, p_id: id }),
        setPin: (pw, id, pin) => rpc("admin_set_pin", { p_pw: pw, p_id: id, p_pin: pin }),
        election: (pw, action, confirm) => rpc("admin_election", { p_pw: pw, p_action: action, p_confirm: confirm || null }),
        setPhases: (pw, phases) => rpc("admin_set_phases", { p_pw: pw, p_phases: phases }),
        changePassword: (pw, n) => rpc("admin_change_password", { p_pw: pw, p_new: n }),
        p2: (pw, action, p) => rpc("admin_phase2", { p_pw: pw, p_action: action, p: p || {} })
      }
    };
  }

  /* ───────────── وضع المعاينة (ذاكرة فقط) ───────────── */
  function makePreview() {
    const db = {
      travelers: [
        { id: 1, name: "تركي", title: "رومانسي جديد", slogan: "" },
        { id: 2, name: "أحمد", title: "المسلّك", slogan: "" },
        { id: 3, name: "محمد", title: "كبيرنا", slogan: "" },
        { id: 4, name: "عبدالله البناوي", title: "تحت التجربة", slogan: "" },
        { id: 5, name: "عبدالله الحقبان", title: "الهدّار", slogan: "" }
      ].map((t) => ({ ...t, photo: "", sort_order: t.id, active: true })),
      pins: { 1: "1111", 2: "2222", 3: "3333", 4: "4444", 5: "5555" },
      elections: [{ id: 1, round: 1, status: "open", candidate_ids: [1, 2, 3, 4, 5], voter_ids: [1, 2, 3, 4, 5], auto_announce: true }],
      ballots: [], votes: [],
      phases: { election: true, suggestions: true, places_vote: false, schedule: false, final_program: false },
      sug: [], owners: { breakfast: 3, lunch: 5, dinner: 1, shopping: 3, activities: 2, walks: 4 }, p2closed: false, deadline: null,
      adminPw: "preview123"
    };
    const subs = new Set();
    const cur = () => db.elections[db.elections.length - 1];
    const ok = (x) => Promise.resolve({ ok: true, ...(x || {}) });
    const no = (error, x) => Promise.resolve({ ok: false, error, ...(x || {}) });
    const voted = (e) => db.ballots.filter((b) => b.e === e.id);
    const active = () => db.travelers.filter((t) => t.active).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id).map((t) => t.id);

    function publicState() {
      const e = cur(); const ann = e.status === "announced";
      return {
        election_id: e.id, round: e.round, status: e.status, candidate_ids: e.candidate_ids.slice(),
        eligible_count: e.voter_ids.length, voted_count: voted(e).length,
        winner_id: ann ? e.winner_id : null, decided_by: ann ? e.decided_by : null,
        tied_ids: ["tie", "announced"].includes(e.status) ? e.tied_ids || null : null,
        results: ann ? e.results : null, phases: { ...db.phases }, updated_at: new Date().toISOString()
      };
    }
    function emit() { const s = publicState(); subs.forEach((cb) => setTimeout(() => cb(s), 60)); }
    const subs2 = new Set();
    const CATS = ["breakfast", "lunch", "dinner", "walks", "shopping", "activities"];
    function p2state() {
      const counts = {}; db.sug.forEach((x) => (counts[x.category] = (counts[x.category] || 0) + 1));
      return { closed: db.p2closed, deadline: db.deadline, total: db.sug.length, counts, owners: { ...db.owners }, updated_at: new Date().toISOString() + Math.random() };
    }
    function emit2() { const s = p2state(); subs2.forEach((cb) => setTimeout(() => cb(s), 60)); }
    const p2open = () => db.phases.suggestions && !db.p2closed && (!db.deadline || Date.now() < Date.parse(db.deadline));
    const amir = () => { const e = [...db.elections].reverse().find((x) => x.status === "announced" && x.winner_id); return e ? e.winner_id : null; };
    const norm = (n) => String(n || "").replace(/\s+/g, "").toLowerCase();
    function clean(p) {
      return { category: p.category, name: String(p.name || "").trim(), area: String(p.area || "").trim(), maps_url: String(p.maps_url || "").trim(),
        note: String(p.note || "").trim(), price: Math.max(0, Math.min(3, +p.price || 0)), photo: p.photo || "" };
    }
    function valid(c) {
      return CATS.includes(c.category) && c.name.length >= 2 && c.name.length <= 60 && c.area.length <= 40 && c.note.length <= 160 &&
        (!c.maps_url || /^https:\/\//.test(c.maps_url));
    }

    function finalize(e) {
      const rows = e.candidate_ids.map((id) => ({ id, votes: db.votes.filter((v) => v.e === e.id && v.c === id).length }))
        .sort((a, b) => b.votes - a.votes || a.id - b.id);
      const max = rows[0].votes; const leaders = rows.filter((r) => r.votes === max).map((r) => r.id).sort((a, b) => a - b);
      e.results = { total: rows.reduce((s, r) => s + r.votes, 0), rows };
      if (leaders.length === 1) {
        e.winner_id = leaders[0]; e.decided_by = "vote"; e.status = e.auto_announce ? "announced" : "closed";
      } else if (e.round === 1) {
        e.status = "runoff"; e.tied_ids = leaders;
        db.elections.push({ id: e.id + 1, round: e.round + 1, status: "open", candidate_ids: leaders, voter_ids: e.voter_ids.slice(), auto_announce: e.auto_announce });
      } else { e.status = "tie"; e.tied_ids = leaders; }
    }
    function checkPin(id, pin) {
      const t = db.travelers.find((x) => x.id === id && x.active);
      if (!t) return { ok: false, error: "unknown_traveler" };
      if (!db.pins[id]) return { ok: false, error: "no_pin" };
      if (db.pins[id] !== pin) return { ok: false, error: "bad_pin", left: 4 };
      return { ok: true };
    }
    const adminGuard = (pw) => pw === db.adminPw;

    return {
      preview: true,
      travelers: async () => db.travelers.filter((t) => t.active).map((t) => ({ ...t })),
      state: async () => publicState(),
      subscribe(cb) { subs.add(cb); return () => subs.delete(cb); },
      async verify(id, pin) {
        const c = checkPin(id, pin); if (!c.ok) return c;
        const e = cur(); const t = db.travelers.find((x) => x.id === id);
        return { ok: true, id, name: t.name, eligible: e.voter_ids.includes(id), has_voted: voted(e).some((b) => b.v === id) };
      },
      async vote(id, pin, cand) {
        const c = checkPin(id, pin); if (!c.ok) return c;
        const e = cur();
        if (e.status !== "open") return no("not_open");
        if (!e.voter_ids.includes(id)) return no("not_eligible");
        if (cand === id) return no("self_vote");
        if (!e.candidate_ids.includes(cand)) return no("bad_candidate");
        if (voted(e).some((b) => b.v === id)) return no("already_voted");
        db.ballots.push({ e: e.id, v: id }); db.votes.push({ e: e.id, c: cand });
        if (voted(e).length >= e.voter_ids.length) finalize(e);
        emit(); return ok();
      },
      p2: {
        state: async () => p2state(),
        async list(id, pin) {
          const me = id && checkPin(id, pin).ok;
          return db.sug.slice().sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map(({ author, ...x }) => ({ ...x, mine: !!me && author === id }));
        },
        async add(id, pin, p) {
          if (!checkPin(id, pin).ok) return no("bad_pin"); if (!p2open()) return no("closed");
          const c = clean(p); if (!valid(c)) return no("invalid");
          if (db.sug.some((x) => x.category === c.category && norm(x.name) === norm(c.name))) return no("duplicate");
          const sid = "s" + Date.now() + Math.random().toString(36).slice(2, 6);
          db.sug.push({ id: sid, ...c, author: id, created_at: new Date().toISOString() }); emit2(); return ok({ id: sid });
        },
        async update(id, pin, sid, p) {
          if (!checkPin(id, pin).ok) return no("bad_pin"); if (!p2open()) return no("closed");
          const x = db.sug.find((y) => y.id === sid && y.author === id); if (!x) return no("not_yours");
          const c = clean(p); if (!valid(c)) return no("invalid");
          if (db.sug.some((y) => y.id !== sid && y.category === c.category && norm(y.name) === norm(c.name))) return no("duplicate");
          if (!("photo" in p)) delete c.photo; Object.assign(x, c); emit2(); return ok();
        },
        async remove(id, pin, sid) {
          if (!checkPin(id, pin).ok) return no("bad_pin"); if (!p2open()) return no("closed");
          const n = db.sug.length; db.sug = db.sug.filter((y) => !(y.id === sid && y.author === id));
          if (db.sug.length === n) return no("not_yours"); emit2(); return ok();
        },
        async setOwner(id, pin, cat, owner) {
          if (!checkPin(id, pin).ok) return no("bad_pin"); if (amir() !== id) return no("not_amir");
          if (!CATS.includes(cat)) return no("invalid");
          if (owner == null) delete db.owners[cat]; else db.owners[cat] = owner; emit2(); return ok();
        },
        subscribe(cb) { subs2.add(cb); return () => subs2.delete(cb); }
      },
      /* للمعاينة فقط: صوت عشوائي من مسافر آخر لم يصوّت */
      simulateOther(exceptId) {
        const e = cur(); if (e.status !== "open") return false;
        const left = e.voter_ids.filter((v) => v !== exceptId && !voted(e).some((b) => b.v === v));
        if (!left.length) return false;
        const v = left[Math.floor(Math.random() * left.length)];
        const opts = e.candidate_ids.filter((c) => c !== v);
        this.vote(v, db.pins[v], opts[Math.floor(Math.random() * opts.length)]);
        return true;
      },
      admin: {
        login: async (pw) => (adminGuard(pw) ? { ok: true } : { ok: false, error: "bad_password" }),
        async overview(pw) {
          if (!adminGuard(pw)) return { ok: false, error: "bad_password" };
          const e = cur();
          return {
            ok: true,
            travelers: db.travelers.slice().sort((a, b) => a.sort_order - b.sort_order || a.id - b.id).map((t) => ({
              ...t, has_pin: !!db.pins[t.id], voted: voted(e).some((b) => b.v === t.id), eligible: e.voter_ids.includes(t.id)
            })),
            election: { ...e, voted_count: voted(e).length, results: ["closed", "announced", "tie"].includes(e.status) ? e.results : null },
            phases: { ...db.phases }
          };
        },
        async saveTraveler(pw, p) {
          if (!adminGuard(pw)) return no("bad_password");
          let t = db.travelers.find((x) => x.id === p.id);
          if (!t) { t = { id: Math.max(0, ...db.travelers.map((x) => x.id)) + 1, photo: "" }; db.travelers.push(t); }
          Object.assign(t, { name: p.name, title: p.title || "", slogan: p.slogan || "", sort_order: p.sort_order ?? t.id, active: p.active !== false });
          if ("photo" in p) t.photo = p.photo;
          emit(); return ok({ id: t.id });
        },
        async deleteTraveler(pw, id) {
          if (!adminGuard(pw)) return no("bad_password");
          if (db.ballots.some((b) => b.v === id) || db.votes.some((v) => v.c === id)) return no("in_use");
          db.travelers = db.travelers.filter((t) => t.id !== id); delete db.pins[id]; emit(); return ok();
        },
        async setPin(pw, id, pin) {
          if (!adminGuard(pw)) return no("bad_password");
          if (!/^\d{4}$/.test(pin)) return no("pin_format");
          if (Object.entries(db.pins).some(([k, v]) => +k !== id && v === pin)) return no("pin_taken");
          db.pins[id] = pin; return ok();
        },
        async election(pw, action, confirm) {
          if (!adminGuard(pw)) return no("bad_password");
          const e = cur(); const act = active();
          if (action === "open") {
            if (e.status === "draft") {
              if (act.length < 2) return no("need_travelers");
              const miss = act.filter((id) => !db.pins[id]).length; if (miss) return no("missing_pins", { count: miss });
              e.candidate_ids = act; e.voter_ids = act; e.status = "open";
            } else if (e.status === "paused") e.status = "open"; else return no("bad_state");
          } else if (action === "pause") { if (e.status !== "open") return no("bad_state"); e.status = "paused"; }
          else if (action === "finalize") {
            if (!["open", "paused"].includes(e.status)) return no("bad_state");
            if (!db.votes.some((v) => v.e === e.id)) return no("no_votes"); finalize(e);
          } else if (action === "announce") { if (e.status !== "closed") return no("bad_state"); e.status = "announced"; }
          else if (action === "auto_on" || action === "auto_off") e.auto_announce = action === "auto_on";
          else if (action === "runoff") {
            if (e.status !== "tie") return no("bad_state");
            db.elections.push({ id: e.id + 1, round: e.round + 1, status: "open", candidate_ids: e.tied_ids.slice(), voter_ids: e.voter_ids.slice(), auto_announce: e.auto_announce });
          } else if (action === "draw") {
            if (e.status !== "tie") return no("bad_state");
            e.winner_id = e.tied_ids[Math.floor(Math.random() * e.tied_ids.length)]; e.decided_by = "draw"; e.status = "announced";
          } else if (action === "reset") {
            if (confirm !== "إعادة") return no("confirm");
            db.elections.push({ id: e.id + 1, round: 1, status: "draft", candidate_ids: act, voter_ids: act, auto_announce: e.auto_announce });
          } else return no("unknown_action");
          emit(); return ok();
        },
        async setPhases(pw, phases) { if (!adminGuard(pw)) return no("bad_password"); db.phases = { ...phases, election: true }; emit(); return ok(); },
        async p2(pw, action, p = {}) {
          if (!adminGuard(pw)) return no("bad_password");
          if (action === "list") return ok({ items: db.sug.map(({ author, photo, ...x }) => ({ ...x, has_photo: !!photo })) });
          if (action === "close") db.p2closed = true; else if (action === "open") db.p2closed = false;
          else if (action === "deadline") db.deadline = p.deadline || null;
          else if (action === "delete") db.sug = db.sug.filter((x) => x.id !== p.id);
          else if (action === "owner") { if (p.traveler_id) db.owners[p.category] = +p.traveler_id; else delete db.owners[p.category]; }
          else return no("unknown_action");
          emit2(); return ok();
        },
        async changePassword(pw, n) {
          if (!adminGuard(pw)) return no("bad_password"); if ((n || "").length < 8) return no("weak"); db.adminPw = n; return ok();
        }
      }
    };
  }

  window.AzwaAPI = LIVE ? makeLive() : Promise.resolve(makePreview());
  window.AzwaAPI_LIVE = LIVE;
})();
