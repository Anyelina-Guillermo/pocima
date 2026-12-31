// Configuración web de Firebase de Pócima.
//
// CÓMO COMPLETARLA (una sola vez):
// 1. En https://console.firebase.google.com crea el proyecto (plan Spark, gratis).
// 2. Authentication → Sign-in method → activa "Correo electrónico/Contraseña".
// 3. Firestore Database → Crear base de datos (modo producción) y pega el
//    contenido de firestore.rules en la pestaña "Reglas".
// 4. Configuración del proyecto (engranaje) → Tus apps → Web (</>) → registra
//    la app y copia aquí los valores de firebaseConfig.
// 5. Authentication → Settings → Authorized domains → agrega tu dominio de
//    GitHub Pages, por ejemplo: tu-usuario.github.io
//
// La apiKey web identifica el proyecto, no es una contraseña: tus datos quedan
// protegidos por el inicio de sesión y por firestore.rules (solo tu usuario).
// Mientras estos valores sigan en "PEGAR_...", Pócima funciona en modo local
// sin internet y avisa que falta conectar Firebase.
window.POCIMA_FIREBASE_CONFIG = {
  apiKey: "PEGAR_API_KEY",
  authDomain: "PEGAR_PROYECTO.firebaseapp.com",
  projectId: "PEGAR_PROYECTO",
  storageBucket: "PEGAR_PROYECTO.appspot.com",
  messagingSenderId: "PEGAR_SENDER_ID",
  appId: "PEGAR_APP_ID"
};
