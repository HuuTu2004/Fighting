import '@fontsource/barlow-condensed/latin-900-italic.css';
import './style.css';

if (new URLSearchParams(location.search).has('camera')) {
  void import('./phone.js');
} else {
  void import('./main.js');
}
