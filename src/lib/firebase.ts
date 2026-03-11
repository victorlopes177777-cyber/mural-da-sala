import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

// These will be provided by the user in the Firebase Console
// For this demo, we'll use placeholder values that the user should replace
// However, since I cannot ask the user for keys, I will provide a way to use them if they exist
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "placeholder",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "placeholder",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "placeholder",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "placeholder",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "placeholder",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "placeholder"
};

const isFirebaseConfigured = 
  import.meta.env.VITE_FIREBASE_API_KEY && 
  import.meta.env.VITE_FIREBASE_API_KEY !== "placeholder" &&
  import.meta.env.VITE_FIREBASE_API_KEY !== "";

let app;
let auth: any;
let googleProvider: any;

try {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  googleProvider = new GoogleAuthProvider();
} catch (e) {
  console.error("Firebase initialization failed:", e);
  // Fallback for demo mode
  auth = { 
    onAuthStateChanged: (callback: (user: any) => void) => {
      // Immediately notify that there is no firebase user
      callback(null);
      return () => {};
    } 
  }; 
}

export { auth, googleProvider, isFirebaseConfigured };
