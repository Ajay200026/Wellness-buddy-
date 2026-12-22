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
const { coffeeUrl, feedbackFormUrl } = window.SITE;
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
$('#rateNote').textContent = feedbackFormUrl
  ? 'Send opens a short feedback form.'
  : 'Send opens a public GitHub issue with your rating, ready to submit (GitHub account needed).';
$('#send').onclick = () => {
  const text = $('#comment').value.trim();
  const url = feedbackFormUrl || `https://github.com/${REPO}/issues/new?` + new URLSearchParams({
    title: `Rating: ${rating}/5`,
    body: `${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}\n\n${text}`,
  });
  window.open(url, '_blank', 'noopener');
};

if (coffeeUrl) { $('#coffeeBtn').href = coffeeUrl; $('#coffee').hidden = false; }
