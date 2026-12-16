import { getApp, getApps, initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const firebaseConfig = {
  apiKey: 'AIzaSyCes6lQPs7eM-fDoEe8Xbt4bUZdyYg9kBo',
  authDomain: 'vendordiwali.firebaseapp.com',
  projectId: 'vendordiwali',
  storageBucket: 'vendordiwali.firebasestorage.app',
  messagingSenderId: '780608079311',
  appId: '1:780608079311:web:2de2b97f44c59c09bbfeba',
  measurementId: 'G-H05940YD0E',
}

const app = getApps().length ? getApp() : initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)
