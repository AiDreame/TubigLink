import type { Metadata } from "next";
import Link from "next/link";
import { Droplets, Truck, MapPin, Bell } from "lucide-react";

export const metadata: Metadata = {
  title: "Get the TubigLink app",
  description: "Order purified, mineral and alkaline water from refilling stations near you. Get the TubigLink app for Android and iPhone.",
};

// Store links are set once the app is published (see .env.example).
const PLAY_URL = process.env.NEXT_PUBLIC_PLAY_STORE_URL || "";
const APPLE_URL = process.env.NEXT_PUBLIC_APP_STORE_URL || "";

function StoreButton({ href, label, sub }: { href: string; label: string; sub: string }) {
  const inner = (
    <span className="flex flex-col items-start leading-tight">
      <span className="text-[11px] opacity-80">{href ? sub : "Coming soon to"}</span>
      <span className="text-lg font-semibold">{label}</span>
    </span>
  );
  return href ? (
    <a
      href={href}
      className="flex min-w-[200px] items-center justify-center rounded-2xl bg-black px-6 py-3 text-white shadow-lg transition hover:bg-gray-800"
    >
      {inner}
    </a>
  ) : (
    <span
      aria-disabled="true"
      className="flex min-w-[200px] items-center justify-center rounded-2xl bg-black/70 px-6 py-3 text-white"
    >
      {inner}
    </span>
  );
}

const FEATURES = [
  { icon: MapPin, text: "Stations near you, anywhere in the Philippines" },
  { icon: Truck, text: "Follow your delivery live on the map" },
  { icon: Bell, text: "Get notified when your water is on the way" },
];

export default function GetAppPage() {
  return (
    <main className="min-h-screen bg-gradient-to-br from-blue-600 via-blue-700 to-cyan-600 text-white">
      <div className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 py-16 text-center">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-3xl bg-white/15 shadow-xl">
          <Droplets className="h-10 w-10" aria-hidden="true" />
        </div>
        <h1 className="text-4xl font-bold md:text-5xl">
          Tubig, <span className="text-yellow-300">delivered!</span>
        </h1>
        <p className="mt-4 max-w-xl text-lg text-blue-100">
          TubigLink is an app. Order drinking water from local refilling stations and get it delivered to your door.
        </p>

        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <StoreButton href={PLAY_URL} label="Google Play" sub="Get it on" />
          <StoreButton href={APPLE_URL} label="App Store" sub="Download on the" />
        </div>

        <ul className="mt-12 grid gap-4 text-left sm:grid-cols-3">
          {FEATURES.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-3 rounded-2xl bg-white/10 p-4">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-yellow-300" aria-hidden="true" />
              <span className="text-sm">{text}</span>
            </li>
          ))}
        </ul>

        <div className="mt-12 rounded-2xl bg-white/10 px-5 py-4 text-sm text-blue-100">
          Own a water refilling station?{" "}
          <Link href="/auth/login" className="font-semibold text-white underline">
            Sign in
          </Link>{" "}
          or{" "}
          <Link href="/auth/register?role=provider" className="font-semibold text-white underline">
            register your station
          </Link>{" "}
          on this website.
        </div>

        <nav className="mt-10 flex gap-6 text-xs text-blue-200" aria-label="Legal">
          <Link href="/privacy" className="hover:text-white">Privacy</Link>
          <Link href="/terms" className="hover:text-white">Terms</Link>
          <Link href="/refund-policy" className="hover:text-white">Refunds</Link>
        </nav>
      </div>
    </main>
  );
}
