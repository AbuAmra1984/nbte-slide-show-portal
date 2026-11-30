// Staff authentication: sign-in, password recovery and invitation completion (Supabase Auth links).
import { getSupabase } from '../lib/supabase.js';
import { navigate } from '../lib/nav.js';
import { $, $$, withBusy } from '../lib/ui.js';
import { lagosParts } from '../../../shared/schedule.js';

const params = new URLSearchParams(location.search);
const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
const mode = params.get('mode'); // setup | reset | null
const next = safeNext(params.get('next'));
let recoveryEvent = false;

function safeNext(value) {
  // Only allow same-site admin paths to avoid open redirects.
  return value && /^\/admin(\/|$|#)/.test(value) ? value : '/admin';
}

function show(view) {
  $$('[data-view]').forEach((v) => (v.hidden = v.dataset.view !== view));
  const first = $(`[data-view="${view}"] input`);
  if (first) setTimeout(() => first.focus(), 50);
}

function notice(message, type = 'info') {
  const n = $('#notice');
  n.hidden = !message;
  n.textContent = message || '';
  n.classList.toggle('is-error', type === 'error');
}

function friendlyAuthError(error) {
  const m = (error?.message || '').toLowerCase();
  if (m.includes('invalid login')) return 'That email and password do not match our records.';
  if (m.includes('email not confirmed')) return 'Please open the invitation email and set your password first.';
  if (m.includes('banned') || m.includes('user is banned')) return 'This account has been deactivated. Contact the Super Administrator.';
  if (m.includes('rate') || m.includes('too many')) return 'Too many attempts. Please wait a few minutes and try again.';
  if (m.includes('same') && m.includes('password')) return 'Choose a password different from your previous one.';
  if (m.includes('weak') || m.includes('pwned')) return 'That password is too easy to guess. Try a longer one.';
  if (m.includes('fetch') || m.includes('network')) return 'You appear to be offline. Check the connection and try again.';
  return 'We could not complete that request. Please try again.';
}

async function verifyStaff(sb) {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return false;
  const { data: profile } = await sb.from('profiles').select('role, status').eq('id', user.id).maybeSingle();
  if (!profile || profile.status !== 'active') {
    await sb.auth.signOut();
    notice(profile ? 'This account has been deactivated. Contact the Super Administrator.' : 'Your account has not been set up for the portal yet. Contact the Super Administrator.', 'error');
    show('signin');
    return false;
  }
  return true;
}

function scorePassword(pw) {
  let s = 0;
  if (pw.length >= 10) s++;
  if (pw.length >= 14) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return pw ? Math.max(1, s) : 0;
}

async function main() {
  const art = $('#art-clock');
  const tick = () => (art.textContent = lagosParts().time.toUpperCase());
  tick();
  setInterval(tick, 1000);

  // Toggle password visibility
  $$('.pw-toggle').forEach((b) => b.addEventListener('click', () => {
    const input = b.previousElementSibling;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    b.textContent = showing ? 'Show' : 'Hide';
    b.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  }));
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => { notice(''); show(b.dataset.go); }));

  if (hash.get('error')) {
    notice('');
    show('expired');
    return;
  }

  let sb;
  try {
    sb = await getSupabase();
  } catch {
    notice('The portal is not connected to its database yet. Please contact the ICT unit.', 'error');
    show('signin');
    return;
  }

  sb.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') {
      recoveryEvent = true;
      openPasswordForm('reset');
    }
  });

  const { data: { session } } = await sb.auth.getSession();
  const linkType = hash.get('type'); // invite | recovery | signup | magiclink

  if (mode === 'setup' || mode === 'reset' || linkType === 'invite' || linkType === 'recovery') {
    if (session) openPasswordForm(mode === 'reset' || linkType === 'recovery' ? 'reset' : 'setup');
    else show('expired');
  } else if (session) {
    if (await verifyStaff(sb)) navigate(next);
  } else {
    if (params.get('reason') === 'expired') notice('Your session ended. Please sign in again.');
    if (params.get('reason') === 'signed-out') notice('You have been signed out.');
    show('signin');
  }

  function openPasswordForm(kind) {
    $('#pw-title').textContent = kind === 'reset' ? 'Choose a new password' : 'Create your password';
    $('#pw-sub').textContent = kind === 'reset'
      ? 'Enter a new password for your NBTE staff account.'
      : 'Welcome to the NBTE Slide Show Portal. Choose a password only you know.';
    try {
      history.replaceState(null, '', `/login?mode=${kind}`); // drop tokens from the address bar
    } catch {
      /* sandboxed preview frame */
    }
    show('password');
  }

  $('#form-signin').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const email = f.email.value.trim();
    const password = f.password.value;
    if (!email || !password) return notice('Enter your email and password.', 'error');
    withBusy(f.querySelector('[type=submit]'), async () => {
      notice('');
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) return notice(friendlyAuthError(error), 'error');
      if (await verifyStaff(sb)) navigate(next);
    });
  });

  $('#form-forgot').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const email = f.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return notice('Enter a valid email address.', 'error');
    withBusy(f.querySelector('[type=submit]'), async () => {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/login?mode=reset` });
      if (error && /rate|too many/i.test(error.message)) return notice(friendlyAuthError(error), 'error');
      // Neutral wording: never reveal whether an account exists.
      notice('If that email belongs to a staff account, a reset link is on its way. It expires in one hour.');
      show('signin');
    });
  });

  const pwForm = $('#form-password');
  pwForm.password.addEventListener('input', () => {
    const score = scorePassword(pwForm.password.value);
    $('.meter').dataset.score = String(score);
    $('#meter-text').textContent = ['At least 10 characters, mixing letters, numbers or symbols.', 'Too weak', 'Could be stronger', 'Good password', 'Strong password'][score];
  });
  pwForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const pw = pwForm.password.value;
    if (pw.length < 10) return notice('Use at least 10 characters.', 'error');
    if (pw !== pwForm.confirm.value) return notice('The two passwords do not match.', 'error');
    withBusy(pwForm.querySelector('[type=submit]'), async () => {
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) return notice(friendlyAuthError(error), 'error');
      notice('Password saved. Taking you to the dashboard…');
      if (await verifyStaff(sb)) setTimeout(() => navigate('/admin'), 700);
    });
  });
  void recoveryEvent;
}

main();
