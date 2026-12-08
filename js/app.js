// Shell: loads data, builds the header, switches between views.

import { Store } from './store.js';
import { ctx, initFilters, play, rankNow, enrichTop, findRoutine } from './ctx.js';
import { h } from './dom.js';
import { toast } from './modal.js';
import { mountToday, unmountToday } from './views/today.js';
import { mountLibrary } from './views/library.js';
import { mountTeachers } from './views/teachers.js';
import { mountTeacherPage } from './views/teacherpage.js';
import { aiStatus } from './gemini.js';
import { mountJournal } from './views/journal.js';
import { mountSettings } from './views/settings.js';
import { APP_NAME } from './brand.js';

const TABS = [['today', 'Today', mountToday], ['library', 'Library', mountLibrary], ['teachers', 'Teachers', mountTeachers], ['journal', 'Journal', mountJournal], ['settings', 'Settings', mountSettings]];
let mounted = null;

/** What the address says: a tab, or one teacher's page (#teacher/<name>, which counts as part of the Teachers tab). */
function routeFromHash() {
  const raw = location.hash.slice(1);
  if (raw.startsWith('teacher/')) {
    let name = '';
    try { name = decodeURIComponent(raw.slice(8)).trim(); } catch { /* a broken link: fall through to the list */ }
    if (name) return { tab: 'teachers', teacher: name };
  }
  return { tab: TABS.some(([t]) => t === raw) ? raw : 'today' };
}

function show(route) {
  const key = route.teacher ? `teacher:${route.teacher}` : route.tab;
  if (key === mounted) return;
  if (mounted === 'today') unmountToday();
  mounted = key;
  ctx.ui.tab = route.tab;
  for (const a of document.querySelectorAll('nav a')) a.toggleAttribute('aria-current', a.dataset.tab === route.tab);
  const main = document.getElementById('main');
  main.replaceChildren();
  const [, label, mount] = TABS.find(([t]) => t === route.tab);
  if (route.teacher) { mountTeacherPage(main, route.teacher); document.title = `${route.teacher} · ${APP_NAME}`; window.scrollTo(0, 0); } else { mount(main); document.title = `${label} · ${APP_NAME}`; }
}

function navigate(tab) {
  show({ tab });
  if (location.hash.slice(1) !== tab) location.hash = tab;
}

/** Open a teacher's page: from a name, or anything with a channel name (a video). The Back button returns to where you were. */
function openTeacher(ref) {
  const name = String((typeof ref === 'string' ? ref : ref?.channel || ref?.name || ref?.channelId) ?? '').trim();
  if (!name) return;
  if (!mounted?.startsWith('teacher:')) ctx.ui.teacherFrom = ctx.ui.tab;
  show({ tab: 'teachers', teacher: name });
  const hash = `teacher/${encodeURIComponent(name)}`;
  if (location.hash.slice(1) !== hash) location.hash = hash;
}

/** When the server is updated (a new build is deployed), say so and offer a reload; nothing is lost because everything is already saved. */
function watchForUpdates(store) {
  const seconds = store.server.pollSeconds;
  if (store.mode !== 'server' || !seconds || !store.server.build) return;
  const shown = { value: false };
  const check = async () => {
    if (shown.value || document.visibilityState === 'hidden') return;
    const now = await store.currentBuild();
    if (!now?.build || now.build === store.server.build) return;
    shown.value = true;
    document.getElementById('banner').append(h('p', { class: 'banner update', role: 'status', id: 'update-banner' },
      `A new version of ${APP_NAME} is ready (${now.version}). `,
      h('button', { class: 'link', type: 'button', id: 'update-reload', onclick: async () => {
        if (!(await store.flushReliably())) { toast('The latest changes aren’t saved on the server yet, so I haven’t reloaded. Try again in a moment.', 'error'); return; }
        location.reload();
      } }, 'Reload to use it'),
      ' — your data is already saved.'));
  };
  setInterval(check, seconds * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
}

async function main() {
  const store = await new Store().init();
  ctx.store = store;
  initFilters();
  aiStatus().then(() => ctx.hooks.renderResults?.());   // is the AI helper set up? (cached for the buttons that depend on it; nothing is sent to Google). If the answer comes after the first drawing, draw again.
  ctx.hooks.toast = toast;
  ctx.hooks.navigate = navigate;
  ctx.hooks.openTeacher = openTeacher;

  document.getElementById('nav').replaceChildren(...TABS.map(([t, label]) =>
    h('a', { href: `#${t}`, 'data-tab': t, onclick: (e) => { e.preventDefault(); navigate(t); } }, label)));

  window.addEventListener('hashchange', () => show(routeFromHash()));
  window.addEventListener('pagehide', () => store.flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') store.flush(); });

  show(routeFromHash());
  const where = store.mode === 'server' ? `${APP_NAME} ${store.server.version}${store.server.build ? ` · build ${store.server.build.slice(0, 7)}` : ''}${store.server.user ? ` · signed in as ${store.server.user}` : ''}` : 'Saving in this browser only. Run serve.py to keep your data in files.';
  document.getElementById('storage-note').textContent = where;
  if (store.hostProblem) {
    const { host, allowed } = store.hostProblem;
    document.getElementById('banner').replaceChildren(h('p', { class: 'banner', role: 'alert', id: 'host-banner' },
      `You opened ${APP_NAME} as “${host || 'this address'}”, which the server doesn’t accept, so nothing you do here can be saved on the server. `,
      allowed.length ? `Open it with one of these instead: ${allowed.join(', ')}. ` : '',
      'Or add that name to UNFURL_ALLOWED_HOSTS in the server’s settings (network-settings.bat or unfurl.env), then restart it.'));
  } else if (store.readOnly) {
    document.getElementById('banner').replaceChildren(h('p', { class: 'banner', role: 'alert' }, store.notes.find((n) => /newer version/.test(n)) ?? 'Your data is read-only.'));
  } else {
    for (const note of store.notes) toast(note, 'success', 9000);   // upgrades and recoveries are said out loud, once
  }
  if (store.lastError) toast(store.lastError, 'error');
  watchForUpdates(store);
  store.onMerged = () => toast('Changes you made in another tab or on another device were merged into this page. Reload to see them everywhere.', 'info', 9000);
  store.onSaveState = (ok, message) => {
    const banner = document.getElementById('banner');
    banner.querySelector('#save-banner')?.remove();
    if (!ok) banner.append(h('p', { class: 'banner', role: 'alert', id: 'save-banner' }, `${message} Nothing is lost while this page stays open.`));
    else toast('Saved. The server is back.', 'success');
  };
  window.__unfurl = Object.assign(ctx, { play, rankNow, enrichTop, findRoutine }); // handy for debugging in the console and for tests
}

main().catch((e) => {
  document.getElementById('main').replaceChildren(h('div', { class: 'panel' }, h('h1', null, 'Something went wrong starting up'), h('pre', null, String(e?.stack ?? e))));
});
