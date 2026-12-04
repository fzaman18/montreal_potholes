// firebase-config.js: the four values that connect the map to its Firebase project.
//
// How to fill this in (about 2 minutes):
//   1. Open https://console.firebase.google.com and click the project "What the Hole" (project ID: what-the-hole).
//   2. Click the gear icon next to "Project Overview", then "Project settings".
//   3. Scroll to "Your apps". If there is no web app yet, click the </> button, name it "What the Hole web", and register it
//      (skip "Firebase Hosting"). Firebase then shows a block of code called firebaseConfig.
//   4. Copy the four values below from that block: apiKey, authDomain, projectId, appId. Keep the quote marks.
//
// These values are NOT secret passwords. They only say which project to talk to. What keeps the database safe is the rules
// in firestore.rules. If any of the four is empty, the Reported button and the Report a pothole button stay hidden,
// and the map works exactly as it did before.
window.WTH_FIREBASE = {
  apiKey: "AIzaSyDfG_6xvhqqhMfaPfAS6XyOWkx_cLwBuu4",
  authDomain: "what-the-hole.firebaseapp.com",
  projectId: "what-the-hole",
  appId: "1:660112697999:web:40f6aa86a7f3f68d2ddefa"
};
