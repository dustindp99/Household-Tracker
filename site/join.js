// Shows the invite code from a link like /join/K7M2QXAB, with a button that opens the app.
// When the app is installed, phones usually open such links in the app directly (App Links on
// Android, Universal Links on iPhone),
// so this page is mostly seen by people who don't have it yet.
(function () {
  // The same alphabet the database uses for codes: no 0/O or 1/I.
  var CODE = /^[A-HJ-NP-Z2-9]{8}$/;
  var PACKAGE = 'com.householdtracker.app';
  var SCHEME = 'householdtracker';

  var segment = decodeURIComponent(location.pathname.replace(/^\/join\/?/, '').split('/')[0] || '');
  var code = segment.trim().toUpperCase();

  if (!CODE.test(code)) {
    document.getElementById('invite').hidden = true;
    document.getElementById('invalid').hidden = false;
    return;
  }

  document.getElementById('code').textContent = code;
  document.title = 'Join with code ' + code + ' · Household Tracker';

  var isAndroid = /Android/i.test(navigator.userAgent);
  // iPads ask for the desktop site and report themselves as a Mac, but have a touch screen.
  var isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  var open = document.getElementById('open');

  if (isIOS) {
    // With the app installed, iOS usually opens invite links in it directly (Universal Links).
    // This button covers the rest; without the app, Safari says it can't open the address.
    open.href = SCHEME + '://join/' + code;
    open.hidden = false;
    return;
  }
  if (!isAndroid) {
    document.getElementById('not-phone').hidden = false;
    return;
  }

  // Chrome opens the app if it's installed, and otherwise comes back here with ?app=missing.
  var fallback = location.origin + '/join/' + code + '?app=missing';
  open.href =
    'intent://join/' + code +
    '#Intent;scheme=' + SCHEME +
    ';package=' + PACKAGE +
    ';S.browser_fallback_url=' + encodeURIComponent(fallback) +
    ';end';
  open.hidden = false;

  if (new URLSearchParams(location.search).get('app') === 'missing') {
    document.getElementById('not-installed').hidden = false;
  }
})();
