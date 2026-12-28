import { MISSIONS } from './combat.js';

const $ = id => document.getElementById(id);
export function setupOperations(game, store, launch, sound, click) {
  const ops = $('operations'), hangar = $('hangar');
  const mode = combat => {
    game.combat = combat;
    $('mode-ops').setAttribute('aria-pressed', combat);
    $('mode-free').setAttribute('aria-pressed', !combat);
    ops.hidden = !combat;
    hangar.hidden = combat;
    $('menu').classList.toggle('free', !combat);
    click();
  };
  $('mode-ops').onclick = () => mode(true);
  $('mode-free').onclick = () => mode(false);
  $('btn-settings').onclick = () => { $('settings').hidden = false; };
  $('btn-settings-close').onclick = () => { $('settings').hidden = true; };
  $('btn-sound').onclick = sound;
  $('btn-launch').onclick = launch;
  const list = $('missions-list');
  const select = i => {
    game.operation = i;
    const m = MISSIONS[i];
    $('mission-name').textContent = m.name;
    $('mission-type').textContent = 'Mission 0' + (i + 1) + '   /   ' + m.type;
    $('mission-brief').textContent = m.brief;
    $('mission-index').textContent = '0' + (i + 1) + '  /  03';
    for (const [j, card] of Array.from(list.children).entries()) {
      card.setAttribute('aria-pressed', j === i);
      const best = store.get('best.' + j);
      card.querySelector('small').textContent = best ? 'Best  ' + best : '';
    }
  };
  MISSIONS.forEach((m, i) => {
    const card = document.createElement('button');
    card.innerHTML = `<span class="number">0${i + 1}</span><small></small>
      <strong>${m.name}</strong><span class="level"><i></i><i></i><i></i>${m.level}</span>`;
    card.onclick = () => { select(i); click(); };
    list.append(card);
  });
  $('btn-next').onclick = () => { select(game.operation + 1); launch(); };
  mode(true);
  return () => select(game.operation);
}
