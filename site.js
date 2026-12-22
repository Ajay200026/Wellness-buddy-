const REPO = 'Ajay200026/Wellness-buddy-';
const $ = (s) => document.querySelector(s);

// downloads always point at the newest release
document.querySelectorAll('[data-file]').forEach((a) => {
  a.href = `https://github.com/${REPO}/releases/latest/download/${a.dataset.file}`;
});

// make the hero button match the visitor's computer
const ua = navigator.userAgent;
const os = /Android|iPhone|iPad/.test(ua) ? null : /Windows/.test(ua) ? 'win' : /Mac/.test(ua) ? 'mac' : /Linux/.test(ua) ? 'linux' : null;
if (os) {
  $(`[data-os="${os}"]`).classList.add('on');
  $('#heroDl').textContent = `Download for ${{ win: 'Windows', mac: 'Mac', linux: 'Linux' }[os]}`;
  // a Mac browser can't tell Apple chip from Intel, so send Mac visitors to the choice
  if (os !== 'mac') $('#heroDl').href = $(`[data-os="${os}"] .btn`).href;
}

fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
  .then((r) => (r.ok ? r.json() : null))
  .then((r) => { if (r) $('#version').textContent = `Version ${r.tag_name.replace(/^v/, '')} for Windows, Mac and Linux`; })
  .catch(() => {});

// rating: no server here, so it is handed to a form or a GitHub issue
const { feedbackFormUrl, sheetUrl } = window.SITE;
let rating = 0;
const stars = [1, 2, 3, 4, 5].map((n) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = '★';
  b.setAttribute('aria-label', `${n} star${n > 1 ? 's' : ''}`);
  b.onclick = () => {
    rating = n;
    stars.forEach((s, i) => { s.classList.toggle('lit', i < n); s.setAttribute('aria-pressed', String(i === n - 1)); });
    $('#send').disabled = false;
  };
  $('.stars').append(b);
  return b;
});
$('#rateNote').textContent = sheetUrl ? 'Your rating, comment and name are sent to the developer. No sign-in needed.' : feedbackFormUrl
  ? 'Send opens a short feedback form.'
  : 'Send opens a public GitHub issue with your rating, ready to submit (GitHub account needed).';
$('#send').onclick = async () => {
  const text = $('#comment').value.trim();
  const name = $('#name').value.trim();
  if (sheetUrl) {
    $('#send').disabled = true;
    try {
      // Apps Script sends no CORS headers, so the reply can't be read
      await fetch(sheetUrl, { method: 'POST', mode: 'no-cors', body: new URLSearchParams({ rating, comment: text, name }) });
      $('#rateNote').textContent = 'Thank you! Your rating was sent.';
      $('#comment').value = '';
      $('#name').value = '';
    } catch {
      $('#rateNote').textContent = "Couldn't send. Please check your connection and try again.";
      $('#send').disabled = false;
    }
    return;
  }
  const url = feedbackFormUrl || `https://github.com/${REPO}/issues/new?` + new URLSearchParams({
    title: `Rating: ${rating}/5`,
    body: `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}\n\n${text}${name ? `\n\n- ${name}` : ''}`,
  });
  window.open(url, '_blank', 'noopener');
};

// coffee: open a UPI app on the visitor's phone
const UPI_ID = 'ajayshetty636013@okaxis';
const query = `pa=${UPI_ID}&pn=Ajayshetty%20S&cu=INR`;
const isIos = /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1);
const apps = /Android/.test(ua)
  ? [['☕ Buy me a coffee', `upi://pay?${query}`]] // Android lists the installed UPI apps
  : isIos // iPhone has no app list, so one button per app
    ? [['☕ Google Pay', `gpay://upi/pay?${query}`], ['☕ PhonePe', `phonepe://pay?${query}`], ['☕ Paytm', `paytmmp://pay?${query}`]]
    : []; // computers have no UPI apps: scan the QR
apps.forEach(([label, href]) => {
  const a = document.createElement('a');
  a.className = 'btn gold';
  a.textContent = label;
  a.href = href;
  $('#upiApps').append(a);
});
if (apps.length) $('#upiHint').textContent = "Tap to open your UPI app. If the payment is declined, copy the UPI ID and pay to it inside the app.";
$('#copyUpi').onclick = async () => {
  try {
    await navigator.clipboard.writeText(UPI_ID);
    $('#copyUpi').textContent = 'Copied ✓';
  } catch {
    $('#copyUpi').textContent = UPI_ID;
  }
};
