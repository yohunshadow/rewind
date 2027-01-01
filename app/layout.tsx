import type { Metadata } from "next";
import { Cursor } from "@/components/Cursor";
import "./globals.css";

export const metadata: Metadata = {
  title: "REWIND",
  description: "Turn a phone video of everyday physics into a playable 3D experiment.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Cursor />
        {children}
      </body>
    </html>
  );
}
