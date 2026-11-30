// Firebase の設定値のひな形です。
// 1. このファイルをコピーして、同じフォルダに「firebase-config.js」という名前で保存します。
// 2. Firebase コンソール（プロジェクトの設定 → マイアプリ → SDK の設定と構成 → 構成）に表示される値を貼り付けます。
// firebase-config.js が無いときや projectId が空のときは、記録はブラウザ（localStorage）にだけ保存されます。
// この値はブラウザに公開される前提のもので、秘密の鍵ではありません。データの保護は firestore.rules で行います。
window.FIREBASE_CONFIG = {
  apiKey: "",
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "",
  storageBucket: "your-project-id.appspot.com",
  messagingSenderId: "",
  appId: ""
};
