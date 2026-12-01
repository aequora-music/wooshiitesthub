// The Firebase web config for the job finder (docs/online-setup.md, step 6; Alex, Dec 1, 2026). These values name
// the project; they are not secret. The Firestore rules (config/firestore.rules) are what keep her data private.
// null = not set up yet: the web door says "Cloud not set up yet" and the desktop app works without sync.
export const firebaseConfig = {
  apiKey: 'AIzaSyCYnkpKcQTcPAS3laJK9f5Dw-FoAWsyQF8',
  authDomain: 'wonshil-job-finder.firebaseapp.com',
  projectId: 'wonshil-job-finder',
  storageBucket: 'wonshil-job-finder.firebasestorage.app',
  messagingSenderId: '949590539392',
  appId: '1:949590539392:web:36de5bbc9774ed22c9ba65',
};
