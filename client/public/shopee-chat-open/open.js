const details = document.querySelector('#copy-details');
const buyerField = document.querySelector('#buyer');
const button = document.querySelector('#copy');
const status = document.querySelector('#status');
const directLink = document.querySelector('#open');

let username;

function showBuyer() {
  // The fragment travels with the Discord link and stays in the browser.
  const names = new URLSearchParams(location.hash.slice(1)).getAll('username');
  username = names.length === 1 && /^(?=.*[a-z])[a-z0-9_][a-z0-9_.-]{1,63}$/iu.test(names[0])
    ? names[0] : null;
  buyerField.value = username ?? '';
  details.hidden = !username;
  document.querySelector('#no-name').hidden = Boolean(username);
  status.textContent = 'เมื่อเปิด Shopee แล้ว ให้วางชื่อในช่องค้นหาแชท';
}

button.addEventListener('click', async () => {
  const name = username;
  if (!name) return;
  button.disabled = true;
  try {
    // Start the write during the click, then navigate after it resolves.
    await navigator.clipboard.writeText(name);
    if (username === name) location.assign(directLink.href);
  } catch {
    if (username === name) {
      status.textContent = 'คัดลอกอัตโนมัติไม่ได้ กดค้างที่ชื่อเพื่อคัดลอก แล้วแตะเปิดกล่องแชท Shopee';
      buyerField.focus();
      buyerField.select();
    }
  } finally {
    button.disabled = false;
  }
});

window.addEventListener('hashchange', showBuyer);
showBuyer();
