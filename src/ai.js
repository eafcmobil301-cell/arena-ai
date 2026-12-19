// هوش مصنوعی دشمن — موج‌های حمله، برد/باخت
import { WAVES, DIFFICULTY } from './config.js';

export function createAI(ctx) {
  const st = {
    time: 0,
    nextRaid: WAVES.enemyFirst,
    raidNo: 0,
    over: false,
    difficulty: ctx.difficulty || 'normal',
  };
  const D = DIFFICULTY[st.difficulty] || DIFFICULTY.normal;

  function pickHomeTarget() {
    const city = ctx.cities.home;
    const keys = city.buildings.filter(b => b.alive && b.isKey);
    if (!keys.length) return null;
    return keys[Math.floor(Math.random() * keys.length)];
  }

  function raid() {
    st.raidNo++;
    const n = 1 + Math.floor(Math.random() * 2) + (st.raidNo > 3 ? 1 : 0);
    ctx.log(`⚠️ موج حمله دشمن #${st.raidNo} — ${n} جنگنده در حال برخاستن!`, 'enemy');
    for (let i = 0; i < n; i++) {
      const tgt = pickHomeTarget();
      if (!tgt) break;
      setTimeout(() => {
        if (st.over) return;
        ctx.units.spawnEnemyFighter({ x: tgt.x, z: tgt.z }, (ev, f, p) => {
          if (ev === 'bomb') ctx.combat.dropBomb(p.x, p.z, 'enemy', 'smart155');
          if (ev === 'liftoff') ctx.log('🛫 جنگنده دشمن از باند بلند شد', 'enemy');
        });
      }, i * 2600);
    }
    // پهپادهای رزمی/انتحاری دشمن
    const dn = 1 + (st.raidNo > 2 ? 1 : 0);
    for (let i = 0; i < dn; i++) {
      const tgt = pickHomeTarget();
      if (!tgt) break;
      setTimeout(() => {
        if (st.over) return;
        ctx.units.spawnDrone('enemy', { x: tgt.x, z: tgt.z }, (ev, d, p) => {
          if (ev === 'impact' && p) {
            ctx.combat.explode({ x: p.x, y: p.y ?? 0, z: p.z }, 70, 1.7, 'enemy', 110, true);
            ctx.log('💥 پهپاد انتحاری دشمن به هدف برخورد کرد!', 'enemy');
          }
          if (ev === 'bomb' && p) ctx.combat.dropBomb(p.x, p.z, 'enemy', 'smart155');
          if (ev === 'liftoff') ctx.log('🛩️ پهپاد دشمن از باند بلند شد', 'enemy');
        });
      }, 1500 + i * 3800);
    }
    // گاهی موشک کروز دشمن
    if (Math.random() < 0.65) {
      const tgt = pickHomeTarget();
      if (tgt) setTimeout(() => {
        if (st.over) return;
        ctx.combat.fireEnemyStrike({ x: tgt.x, z: tgt.z, y: ctx.world.heightAt(tgt.x, tgt.z) }, 'caliber');
        ctx.log('🚀 موشک دشمن به سمت جزیره شما در راه است!', 'enemy');
      }, 5000 + Math.random() * 5000);
    }
  }

  function update(dt) {
    if (st.over) return;
    st.time += dt;
    // اولین موج و تکرار
    if (st.time >= st.nextRaid) {
      st.nextRaid = st.time + WAVES.enemyInterval * (D.enemyRate / 42);
      raid();
    }
    // برد/باخت
    const homeAlive = ctx.cities.home.aliveKeyCount;
    const enemyAlive = ctx.cities.enemy.aliveKeyCount;
    if (enemyAlive <= 0) { st.over = true; ctx.endGame(true); }
    else if (homeAlive <= 0) { st.over = true; ctx.endGame(false); }
  }

  return {
    state: st,
    update,
    get raidNo() { return st.raidNo; },
    forceRaid: raid,
  };
}
