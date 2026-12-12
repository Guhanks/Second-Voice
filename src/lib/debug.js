// Mentor / tech trace on the elder's result screen. Never shown to an elder: on only
// after /app?debug=1 is opened on that phone (it stays on there, like ?presenter=1),
// and off again with ?debug=0.
const params = typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search);

if (params.has('debug')) {
  try {
    if (params.get('debug') === '0') localStorage.removeItem('sv.debug');
    else localStorage.setItem('sv.debug', '1');
  } catch {
    /* private mode: the URL alone decides */
  }
}

export const DEBUG = (() => {
  if (params.has('debug')) return params.get('debug') !== '0';
  try {
    return localStorage.getItem('sv.debug') === '1';
  } catch {
    return false;
  }
})();
