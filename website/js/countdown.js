/**
 * MagicWish 2027: Live New Year Countdown to 2027-01-01 00:00:00 local time.
 * Fires an automatic joyful firework salvo at midnight!
 */

export function startCountdown(el, onMidnight) {
  if (!el) return () => {};
  const target = new Date('2027-01-01T00:00:00').getTime();
  let midnightFired = false;

  const pad = (n) => String(Math.max(0, Math.floor(n))).padStart(2, '0');

  let id = null;
  const tick = () => {
    const now = Date.now();
    const diff = target - now;
    if (diff <= 0) {
      el.textContent = 'З Новим 2027 роком! Ура!';
      if (!midnightFired) {
        midnightFired = true;
        if (typeof onMidnight === 'function') onMidnight();
      }
      if (id !== null) {
        clearInterval(id);
        id = null;
      }
      return;
    }
    const days = Math.floor(diff / 86400000);
    const hrs = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    const secs = Math.floor((diff % 60000) / 1000);
    if (days > 0) {
      el.textContent = `До 2027 року: ${days} дн ${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    } else {
      el.textContent = `До 2027 року: ${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
    }
  };

  tick();
  if (!midnightFired) {
    id = setInterval(tick, 1000);
  }
  return () => {
    if (id !== null) clearInterval(id);
  };
}
