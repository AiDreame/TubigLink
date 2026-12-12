import type { CapacitorConfig } from '@capacitor/cli';

/**
 * TubigLink native app — Capacitor config (REMOTE-URL mode).
 *
 * The app's screens are served by the TubigLink server (Next.js + API +
 * database). The native app loads them from CAP_SERVER_URL and adds what a
 * browser can't: store presence, push notifications, background location for
 * drivers, deep links, splash screen and icon. See CAPACITOR.md.
 *
 * ⚠️ CONFIG IS EMBEDDED INTO THE NATIVE PROJECT AT SYNC TIME — any change here
 * (including CAP_SERVER_URL) requires `npx cap sync` before building. CI does
 * this on every run.
 *
 * CAP_SERVER_URL: the server's public https address, e.g. https://app.tubiglink.ph.
 * Set it in the environment (GitHub Actions: repository variable CAP_SERVER_URL)
 * before building anything you give to real users. Release builds
 * (CAP_RELEASE=1) refuse to build without it, because the app would load its
 * screens — including payment pages — from an address you do not control.
 */

const DEV_FALLBACK_URL = 'http://10.0.2.2:3000'; // Android emulator → your computer's localhost:3000

function serverUrl(): string {
  const url = (process.env.CAP_SERVER_URL || '').trim().replace(/\/+$/, '');
  const release = process.env.CAP_RELEASE === '1';
  if (!url) {
    if (release) {
      throw new Error(
        'CAP_SERVER_URL is not set. Set it to the TubigLink server address (https://…) before a release build.'
      );
    }
    return DEV_FALLBACK_URL;
  }
  if (release) {
    if (!url.startsWith('https://')) throw new Error(`CAP_SERVER_URL must start with https:// for a release build (got ${url}).`);
    if (/ctonew\.app|ngrok|trycloudflare|loca\.lt|localhost|10\.0\.2\.2/i.test(url)) {
      throw new Error(`CAP_SERVER_URL is a temporary/test address (${url}); use the real domain for a release build.`);
    }
  }
  return url;
}

const url = serverUrl();

const config: CapacitorConfig = {
  appId: 'ph.tubiglink.app', // permanent once published: Android applicationId / iOS bundle id
  appName: 'TubigLink',
  // Placeholder web assets (www/). With server.url set, the WebView loads the
  // remote app and these bundled files are only a fallback/loading page.
  webDir: 'www',
  // The server shows its customer screens only to the app; it recognises the
  // app by this marker (see src/lib/app-client.ts). Not a security check.
  appendUserAgent: 'TubigLinkApp/1',
  server: {
    url,
    // Keeps the WebView origin https so NextAuth's secure cookies work.
    androidScheme: 'https',
    // Plain http only for a local development server.
    cleartext: url.startsWith('http://'),
  },
  android: {
    allowMixedContent: false,
    // Needed by the background-location plugin: without it Android stops
    // location updates after ~5 minutes in the background.
    useLegacyBridge: true,
  },
  // WebView background matches the branded splash (brand blue) so there is no
  // white flash between the native splash and the first web render.
  backgroundColor: '#0EA5E9',
  // iOS Swift Package Manager: avoids a package-name clash with the Firebase plugin.
  experimental: {
    ios: {
      spm: {
        packageOptions: {
          '@capacitor-firebase/messaging': { symlink: true },
        },
      },
    },
  },
  plugins: {
    FirebaseMessaging: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
