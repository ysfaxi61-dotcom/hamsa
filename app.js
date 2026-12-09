/* همسة - anonymous messages, Arabic-first */
(function () {
  'use strict';

  var sb = window.supabase.createClient(window.HAMSA_SUPABASE_URL, window.HAMSA_SUPABASE_ANON_KEY, {
    auth: { flowType: 'implicit' }
  });

  var $ = function (id) { return document.getElementById(id); };
  var views = ['auth-view', 'app-view', 'send-view', 'loading'];

  var ICO = {
    clock: '<svg class="ic"><use href="#i-clock"/></svg>',
    ban: '<svg class="ic"><use href="#i-ban"/></svg>',
    trash: '<svg class="ic"><use href="#i-trash"/></svg>',
    inbox: '<svg class="ic"><use href="#i-inbox"/></svg>'
  };

  function show(id) {
    views.forEach(function (v) { $(v).classList.toggle('hidden', v !== id); });
    window.scrollTo(0, 0);
  }
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._tm);
    t._tm = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }
  function showErr(id, msg) {
    var e = $(id);
    if (!msg) { e.classList.add('hidden'); return; }
    e.textContent = msg;
    e.classList.remove('hidden');
  }
  function busy(btn, on, label) {
    if (on) {
      btn._label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span>';
    } else {
      btn.disabled = false;
      btn.innerHTML = label || btn._label;
    }
  }
  function arDigits(s) {
    return String(s).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; });
  }
  function timeAgo(ts) {
    var s = Math.floor((Date.now() - new Date(ts).getTime()) / 1000);
    if (s < 60) return 'الحين';
    var m = Math.floor(s / 60);
    if (m < 60) return 'قبل ' + arDigits(m) + (m === 1 ? ' دقيقة' : m === 2 ? ' دقيقتين' : m <= 10 ? ' دقائق' : ' دقيقة');
    var h = Math.floor(m / 60);
    if (h < 24) return 'قبل ' + arDigits(h) + (h === 1 ? ' ساعة' : h === 2 ? ' ساعتين' : h <= 10 ? ' ساعات' : ' ساعة');
    var d = Math.floor(h / 24);
    if (d < 30) return 'قبل ' + arDigits(d) + (d === 1 ? ' يوم' : d === 2 ? ' يومين' : d <= 10 ? ' أيام' : ' يوم');
    return new Date(ts).toLocaleDateString('ar');
  }
  function initialOf(name) {
    return (name || '؟').trim().charAt(0) || '؟';
  }

  /* ---------------- state ---------------- */
  var me = null;
  var myProfile = null;
  var pendingEmail = null;

  function baseUrl() {
    return location.origin + location.pathname.replace(/index\.html$/, '');
  }
  function userLink(username) {
    return baseUrl() + '#/u/' + username;
  }

  /* ---------------- router ---------------- */
  function route() {
    var h = location.hash || '';
    var m = h.match(/^#\/u\/([a-z0-9_]{3,20})$/);
    if (m) { openSendPage(m[1]); return; }
    if (h === '' || h === '#/' || h.indexOf('#/auth') === 0) {
      if (me && myProfile) { renderInbox(); show('app-view'); }
      else { showAuth('main'); }
      return;
    }
    if (h.indexOf('#/app') === 0) {
      if (me && myProfile) { renderInbox(); show('app-view'); }
      else { location.hash = '#/auth'; }
      return;
    }
    showAuth('main');
  }
  window.addEventListener('hashchange', route);

  /* ---------------- auth views ---------------- */
  function showAuth(panel) {
    show('auth-view');
    ['auth-main', 'auth-verify', 'auth-forgot'].forEach(function (p) {
      $(p).classList.toggle('hidden', p !== 'auth-' + panel);
    });
  }

  $('tab-login').onclick = function () {
    $('tab-login').classList.add('on'); $('tab-signup').classList.remove('on');
    $('form-login').classList.remove('hidden'); $('form-signup').classList.add('hidden');
    showErr('err-auth', null);
  };
  $('tab-signup').onclick = function () {
    $('tab-signup').classList.add('on'); $('tab-login').classList.remove('on');
    $('form-signup').classList.remove('hidden'); $('form-login').classList.add('hidden');
    showErr('err-auth', null);
  };

  /* login */
  $('btn-login').onclick = async function () {
    showErr('err-auth', null);
    var email = $('li-email').value.trim(), pass = $('li-pass').value;
    if (!email || !pass) return showErr('err-auth', 'أدخل الإيميل وكلمة السر');
    busy(this, true);
    var r = await sb.auth.signInWithPassword({ email: email, password: pass });
    busy(this, false);
    if (r.error) {
      if (/email not confirmed/i.test(r.error.message)) {
        pendingEmail = email;
        await sb.auth.resend({ type: 'signup', email: email });
        $('verify-email').textContent = email;
        showAuth('verify');
        return;
      }
      return showErr('err-auth', 'الإيميل أو كلمة السر غلط، جرب مرة ثانية');
    }
    await bootFromSession();
  };

  /* signup */
  $('btn-signup').onclick = async function () {
    showErr('err-auth', null);
    var username = $('su-username').value.trim().toLowerCase();
    var display = $('su-display').value.trim();
    var email = $('su-email').value.trim();
    var pass = $('su-pass').value;
    if (!/^[a-z0-9_]{3,20}$/.test(username)) return showErr('err-auth', 'اسم المستخدم لازم حروف إنجليزية صغيرة وأرقام و _ (٣-٢٠ حرف)');
    if (!display) return showErr('err-auth', 'أدخل الاسم اللي يظهر للناس');
    if (!email) return showErr('err-auth', 'أدخل إيميلك');
    if (pass.length < 6) return showErr('err-auth', 'كلمة السر لازم ٦ أحرف على الأقل');
    busy(this, true);
    var taken = await sb.from('profiles').select('id').eq('username', username).maybeSingle();
    if (taken.data) { busy(this, false); return showErr('err-auth', 'اسم المستخدم محجوز، جرب غيره'); }
    var r = await sb.auth.signUp({
      email: email, password: pass,
      options: { data: { username: username, display_name: display }, emailRedirectTo: baseUrl() }
    });
    busy(this, false);
    if (r.error) return showErr('err-auth', niceErr(r.error));
    pendingEmail = email;
    $('verify-email').textContent = email;
    showAuth('verify');
    toast('أرسلنا لك الكود');
  };

  /* code boxes: unused in link-based mode, kept for future code flow */
  function wireCodeBox(boxId) {
    var box = $(boxId);
    if (!box) return;
    var inputs = box.querySelectorAll('input');
    inputs.forEach(function (inp, i) {
      inp.addEventListener('input', function () {
        inp.value = inp.value.replace(/[^0-9٠-٩]/g, '');
        if (inp.value && i < inputs.length - 1) inputs[i + 1].focus();
      });
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !inp.value && i > 0) inputs[i - 1].focus();
      });
      inp.addEventListener('paste', function (e) {
        var t = (e.clipboardData || window.clipboardData).getData('text').replace(/[^0-9]/g, '');
        if (t.length >= 6) {
          e.preventDefault();
          for (var j = 0; j < 6; j++) inputs[j].value = t[j] || '';
          inputs[5].focus();
        }
      });
    });
  }
  wireCodeBox('signup-code-box');
  wireCodeBox('reset-code-box');
  function codeOf(boxId) {
    var box = $(boxId);
    if (!box) return '';
    var v = '';
    box.querySelectorAll('input').forEach(function (i) {
      v += i.value.replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); });
    });
    return v;
  }
  function clearCode(boxId) {
    var box = $(boxId);
    if (!box) return;
    box.querySelectorAll('input').forEach(function (i) { i.value = ''; });
  }

  /* confirm-email screen: 6-digit code (primary) + link fallback */
  $('btn-verify-code').onclick = async function () {
    showErr('err-verify', null);
    var code = codeOf('signup-code-box');
    if (code.length !== 6) return showErr('err-verify', 'أدخل الكود كامل (٦ أرقام)');
    if (!pendingEmail) return showErr('err-verify', 'ارجع وسجل من جديد');
    busy(this, true);
    var r = await sb.auth.verifyOtp({ email: pendingEmail, token: code, type: 'signup' });
    busy(this, false);
    if (r.error) { clearCode('signup-code-box'); return showErr('err-verify', 'الكود غلط أو منتهي، تأكد منه أو أرسل كود جديد'); }
    clearCode('signup-code-box');
    await bootFromSession();
  };
  $('btn-verify-done').onclick = async function () {
    busy(this, true);
    await bootFromSession();
    busy(this, false);
    if (!me) { showAuth('verify'); toast('لسه ما وصلنا التأكيد، تأكد إنك فتحت الرابط'); }
  };
  $('resend-signup').onclick = async function () {
    if (!pendingEmail) return;
    await sb.auth.resend({ type: 'signup', email: pendingEmail });
    toast('أرسلنا الكود مرة ثانية');
  };

  /* forgot password */
  $('goto-forgot').onclick = function () { showAuth('forgot'); $('forgot-step1').classList.remove('hidden'); $('forgot-step2').classList.add('hidden'); $('ok-forgot').classList.add('hidden'); };
  $('back-login1').onclick = function () { showAuth('main'); };
  var forgotEmail = null;
  $('btn-forgot-send').onclick = async function () {
    showErr('err-forgot', null);
    var email = $('fp-email').value.trim();
    if (!email) return showErr('err-forgot', 'أدخل إيميلك');
    busy(this, true);
    var r = await sb.auth.resetPasswordForEmail(email, { redirectTo: baseUrl() });
    busy(this, false);
    if (r.error) return showErr('err-forgot', niceErr(r.error));
    forgotEmail = email;
    $('forgot-step1').classList.add('hidden');
    $('forgot-step2').classList.remove('hidden');
    toast('أرسلنا الكود');
  };
  $('btn-forgot-reset').onclick = async function () {
    showErr('err-forgot2', null);
    var pass = $('fp-newpass').value;
    if (pass.length < 6) return showErr('err-forgot2', 'كلمة السر الجديدة لازم ٦ أحرف على الأقل');
    busy(this, true);
    /* code path: verify the emailed 6-digit code, then set the new password */
    var code = codeOf('reset-code-box');
    if (code.length === 6 && forgotEmail) {
      var v = await sb.auth.verifyOtp({ email: forgotEmail, token: code, type: 'recovery' });
      if (v.error) { busy(this, false); clearCode('reset-code-box'); return showErr('err-forgot2', 'كود الاستعادة غلط أو منتهي، أرسل كود جديد'); }
    } else {
      /* link path: user arrived from the reset link and already has a recovery session */
      var s0 = await sb.auth.getSession();
      if (!s0.data.session) { busy(this, false); return showErr('err-forgot2', 'أدخل كود الاستعادة اللي وصل إيميلك'); }
    }
    var u = await sb.auth.updateUser({ password: pass });
    busy(this, false);
    if (u.error) return showErr('err-forgot2', niceErr(u.error));
    $('fp-newpass').value = '';
    clearCode('reset-code-box');
    recoveryMode = false;
    toast('تم تغيير كلمة السر');
    await bootFromSession();
  };

  /* google */
  $('google-btn').onclick = async function () {
    await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: baseUrl() }
    });
  };

  /* logout */
  $('btn-logout').onclick = async function () {
    await sb.auth.signOut();
    me = null; myProfile = null;
    location.hash = '#/auth';
  };

  function niceErr(e) {
    var m = (e && e.message) || '';
    if (/rate limit/i.test(m)) return 'ضغط زايد على الإرسال، انتظر دقيقة وجرب';
    if (/invalid/i.test(m) && /email/i.test(m)) return 'الإيميل غلط، تأكد منه';
    if (/already registered|already been registered/i.test(m)) return 'الإيميل مسجل من قبل، جرب تسجل دخول';
    return 'صار خطأ: ' + m;
  }

  /* ---------------- session boot ---------------- */
  var recoveryMode = (location.hash || '').indexOf('type=recovery') !== -1;
  async function bootFromSession() {
    show('loading');
    var s = await sb.auth.getSession();
    if (recoveryMode && s.data.session) {
      me = s.data.session.user;
      showAuth('forgot');
      $('forgot-step1').classList.add('hidden');
      $('forgot-step2').classList.remove('hidden');
      return;
    }
    me = s.data.session ? s.data.session.user : null;
    if (!me) { showAuth('main'); return; }
    var p = await sb.from('profiles').select('*').eq('id', me.id).maybeSingle();
    myProfile = p.data;
    if (!myProfile) {
      var uname = (me.user_metadata && me.user_metadata.username) || ('u' + me.id.replace(/-/g, '').slice(0, 10));
      var dname = (me.user_metadata && (me.user_metadata.display_name || me.user_metadata.full_name)) || 'مستخدم همسة';
      var ins = await sb.from('profiles').insert({ id: me.id, username: uname, display_name: dname }).select().maybeSingle();
      myProfile = ins.data;
    }
    if (!myProfile) { showAuth('main'); return; }
    if ((location.hash || '').indexOf('#/u/') === 0) { route(); return; }
    location.hash = '#/app';
    renderInbox();
    show('app-view');
  }

  sb.auth.onAuthStateChange(function (event) {
    if (event === 'SIGNED_OUT') { me = null; myProfile = null; route(); }
    if (event === 'PASSWORD_RECOVERY') {
      // user arrived from the reset link: let them pick a new password
      recoveryMode = true;
      showAuth('forgot');
      $('forgot-step1').classList.add('hidden');
      $('forgot-step2').classList.remove('hidden');
    }
    if (event === 'SIGNED_IN') { if (!recoveryMode) bootFromSession(); }
  });

  /* ---------------- inbox ---------------- */
  async function renderInbox() {
    $('me-avatar').textContent = initialOf(myProfile.display_name);
    $('me-name').textContent = myProfile.display_name;
    $('me-uname').textContent = '@' + myProfile.username;
    $('my-link').value = userLink(myProfile.username);

    var r = await sb.from('messages').select('*').eq('recipient_id', me.id)
      .order('created_at', { ascending: false }).limit(100);
    var list = $('msg-list');
    list.innerHTML = '';
    var msgs = r.data || [];
    $('msg-count').textContent = arDigits(msgs.length);
    if (!msgs.length) {
      list.innerHTML = '<div class="empty"><div class="e">' + ICO.inbox + '</div><div>لا همسات بعد<br>انشر رابطك وخلهم يبدون</div></div>';
      return;
    }
    var unreadIds = [];
    msgs.forEach(function (m) {
      if (!m.is_read) unreadIds.push(m.id);
      var d = document.createElement('div');
      d.className = 'msg' + (m.is_read ? '' : ' unread');
      var body = document.createElement('div');
      body.className = 'body';
      body.textContent = m.body;
      if (!m.is_read) {
        var pill = document.createElement('span');
        pill.className = 'new-pill';
        pill.textContent = 'جديدة';
        body.prepend(pill);
      }
      var meta = document.createElement('div');
      meta.className = 'meta';
      var time = document.createElement('span');
      time.className = 'time';
      time.innerHTML = ICO.clock;
      time.appendChild(document.createTextNode(timeAgo(m.created_at)));
      var acts = document.createElement('div');
      acts.className = 'acts';

      var block = document.createElement('button');
      block.innerHTML = ICO.ban;
      block.appendChild(document.createTextNode('حظر المرسل'));
      block.onclick = async function () {
        if (!m.sender_token) return toast('ما نقدر نحظر مرسل هالرسالة');
        var b = await sb.from('blocks').insert({ recipient_id: me.id, sender_token: m.sender_token });
        if (b.error) return toast('صار خطأ بالحظر');
        toast('انحظر المرسل، ما بيرسل لك مرة ثانية');
      };
      var del = document.createElement('button');
      del.className = 'danger';
      del.innerHTML = ICO.trash;
      del.appendChild(document.createTextNode('حذف'));
      del.onclick = async function () {
        var q = await sb.from('messages').delete().eq('id', m.id);
        if (q.error) return toast('ما انحذفت، جرب مرة ثانية');
        d.remove();
        var n = document.querySelectorAll('#msg-list .msg').length;
        $('msg-count').textContent = arDigits(n);
        if (!n) renderInbox();
      };
      acts.appendChild(block);
      acts.appendChild(del);
      meta.appendChild(time);
      meta.appendChild(acts);
      d.appendChild(body);
      d.appendChild(meta);
      list.appendChild(d);
    });
    if (unreadIds.length) {
      sb.from('messages').update({ is_read: true }).in('id', unreadIds).then(function () {
        document.querySelectorAll('#msg-list .msg.unread').forEach(function (el) { el.classList.remove('unread'); });
        document.querySelectorAll('#msg-list .new-pill').forEach(function (el) { el.remove(); });
      });
    }
  }

  /* share actions */
  $('btn-copy').onclick = function () { copyText($('my-link').value); };
  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(function () { toast('اننسخ الرابط'); }, function () { legacyCopy(t); });
    } else legacyCopy(t);
  }
  function legacyCopy(t) {
    var i = $('my-link');
    i.select();
    try { document.execCommand('copy'); toast('اننسخ الرابط'); } catch (e) { toast('انسخه يدوي من المربع'); }
  }
  $('btn-wa').onclick = function () {
    var txt = 'أرسل لي همسة بدون ما أعرف من أنت\n' + $('my-link').value;
    window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
  };
  $('btn-share').onclick = async function () {
    var data = { title: 'همسة', text: 'أرسل لي همسة بدون ما أعرف من أنت', url: $('my-link').value };
    if (navigator.share) {
      try { await navigator.share(data); } catch (e) { /* cancelled */ }
    } else copyText(data.text + '\n' + data.url);
  };
  $('btn-card').onclick = function () { makeStoryCard(); };

  /* story card: 1080x1920 canvas, premium dark */
  function makeStoryCard() {
    var c = document.createElement('canvas');
    c.width = 1080; c.height = 1920;
    var x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, 1080, 1920);
    g.addColorStop(0, '#150a26'); g.addColorStop(.55, '#0a0a10'); g.addColorStop(1, '#260a20');
    x.fillStyle = g; x.fillRect(0, 0, 1080, 1920);
    function glow(cx, cy, r, col) {
      var rg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = rg; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
    }
    glow(950, 220, 540, 'rgba(168,85,247,.4)');
    glow(110, 1680, 500, 'rgba(236,72,153,.35)');
    x.textAlign = 'center'; x.textBaseline = 'middle';

    // speech bubble mark
    function rr(px, py, w, h, r) {
      x.beginPath();
      x.moveTo(px + r, py);
      x.arcTo(px + w, py, px + w, py + h, r);
      x.arcTo(px + w, py + h, px, py + h, r);
      x.arcTo(px, py + h, px, py, r);
      x.arcTo(px, py, px + w, py, r);
      x.closePath();
    }
    var gg = x.createLinearGradient(390, 0, 690, 0);
    gg.addColorStop(0, '#a855f7'); gg.addColorStop(1, '#ec4899');
    x.fillStyle = gg;
    rr(390, 300, 300, 220, 70); x.fill();
    x.beginPath(); x.moveTo(490, 505); x.lineTo(590, 505); x.lineTo(505, 610); x.closePath(); x.fill();
    x.fillStyle = '#fff';
    [-60, 0, 60].forEach(function (dx) { x.beginPath(); x.arc(540 + dx, 410, 24, 0, 7); x.fill(); });

    // brand
    x.fillStyle = '#f4f2fa';
    x.font = '900 160px Cairo, sans-serif';
    x.fillText('همسة', 540, 780);

    // prompt bubble
    x.fillStyle = 'rgba(255,255,255,.07)';
    rr(90, 920, 900, 210, 60); x.fill();
    x.fillStyle = '#e9d5ff';
    x.font = '600 58px "IBM Plex Sans Arabic", sans-serif';
    x.fillText('أرسل لي همسة بدون ما أعرف من أنت', 540, 1025);

    // username pill
    var uname = '@' + myProfile.username;
    x.font = '700 76px "IBM Plex Sans Arabic", sans-serif';
    var w = x.measureText(uname).width + 150;
    var pg = x.createLinearGradient(540 - w / 2, 0, 540 + w / 2, 0);
    pg.addColorStop(0, '#a855f7'); pg.addColorStop(1, '#ec4899');
    x.fillStyle = pg;
    rr(540 - w / 2, 1230, w, 155, 78); x.fill();
    x.fillStyle = '#fff';
    x.fillText(uname, 540, 1312);

    // bottom hint
    x.fillStyle = '#8f8aa3';
    x.font = '500 46px "IBM Plex Sans Arabic", sans-serif';
    x.fillText('الرابط في البايو', 540, 1520);

    var a = document.createElement('a');
    a.download = 'hamsa-story.png';
    a.href = c.toDataURL('image/png');
    a.click();
    toast('انحملت البطاقة، ارفعها للستوري');
  }

  /* ---------------- public send page ---------------- */
  var sendTarget = null;
  var prompts = [
    'وش السر اللي ما قلته لي؟',
    'قول شي ما تقدر تقوله بوجهي',
    'وش أول انطباع أخذته عني؟',
    'وش أكثر شي يعجبك فيني؟',
    'لو تعطيني نصيحة بدون ما أعرفك، وش بتقول؟',
    'وش الشي اللي تتمنى أعرفه عنك؟'
  ];
  var promptIdx = 0, promptTimer = null;

  async function openSendPage(username) {
    show('loading');
    var r = await sb.from('profiles').select('id,username,display_name').eq('username', username).maybeSingle();
    if (!r.data) { location.hash = '#/auth'; return; }
    sendTarget = r.data;
    $('send-avatar').textContent = initialOf(sendTarget.display_name);
    $('send-title').textContent = 'أرسل همسة إلى ' + sendTarget.display_name;
    $('send-form-wrap').classList.remove('hidden');
    $('send-done').classList.add('hidden');
    show('send-view');
    clearInterval(promptTimer);
    promptTimer = setInterval(function () {
      promptIdx = (promptIdx + 1) % prompts.length;
      $('prompt-text').textContent = prompts[promptIdx];
    }, 4000);
  }

  function senderToken() {
    var t = localStorage.getItem('hamsa_sender_token');
    if (!t) {
      t = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
      localStorage.setItem('hamsa_sender_token', t);
    }
    return t;
  }

  $('send-body').addEventListener('input', function () {
    $('char-n').textContent = this.value.length;
  });

  $('btn-send').onclick = async function () {
    showErr('err-send', null);
    var body = $('send-body').value.trim();
    if (!body) return showErr('err-send', 'اكتب شي أول');
    if (!sendTarget) return;
    busy(this, true);
    var r = await sb.from('messages').insert({
      recipient_id: sendTarget.id,
      body: body,
      sender_token: senderToken()
    });
    busy(this, false);
    if (r.error) return showErr('err-send', 'ما وصلت الهمسة، جرب مرة ثانية بعد شوي');
    $('send-body').value = '';
    $('char-n').textContent = '0';
    $('send-form-wrap').classList.add('hidden');
    $('send-done').classList.remove('hidden');
    clearInterval(promptTimer);
  };
  $('btn-another').onclick = function () {
    $('send-done').classList.add('hidden');
    $('send-form-wrap').classList.remove('hidden');
  };
  $('btn-own').onclick = $('btn-own2').onclick = function () {
    location.hash = '#/auth';
  };

  /* ---------------- start ---------------- */
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  bootFromSession();
})();
