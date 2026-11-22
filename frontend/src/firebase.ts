// import { getApp, getApps, initializeApp } from "firebase/app";
// import {
//   getAuth,
//   initializeAuth,
//   getReactNativePersistence,
// } from "firebase/auth";
// import AsyncStorage from "@react-native-async-storage/async-storage";

// const app = getApps().length
//   ? getApp()
//   : initializeApp({
//       apiKey: "AIzaSyDMzf2vZg61d3MIJ9Uhgv-ciclUWOfeSiI",
//       authDomain: "glucomind-57bc0.firebaseapp.com",
//       projectId: "glucomind-57bc0",
//       storageBucket: "glucomind-57bc0.firebasestorage.app",
//       messagingSenderId: "750851588760",
//       appId: "1:750851588760:web:d2abd3efb75249f37ec6ed",
//       measurementId: "G-K0JSWTBL7Y",
//     });

// export const auth = (() => {
//   try {
//     return initializeAuth(app, {
//       persistence: getReactNativePersistence(AsyncStorage),
//     });
//   } catch {
//     return getAuth(app);
//   }
// })();

// firebase.ts
import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, initializeAuth } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Exists in the React Native build at runtime, but is missing from the TypeScript types
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getReactNativePersistence } = require("firebase/auth");

const app = getApps().length
  ? getApp()
  : initializeApp({
      apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
      appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
      storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
      measurementId: process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID,
      messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENSOR_ID,
    });

export const auth = (() => {
  try {
    return initializeAuth(app, {
      persistence: getReactNativePersistence?.(AsyncStorage),
    });
  } catch {
    return getAuth(app); // already initialized (fast refresh)
  }
})();
