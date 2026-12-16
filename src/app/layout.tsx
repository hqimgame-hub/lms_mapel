import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "LMS MGMP TIK 32",
  description: "LMS khusus mata pelajaran TIK dan KKA",
  manifest: "/manifest.json",
};

import { Providers } from "@/components/Providers";
import { IdleTimer } from "@/components/auth/IdleTimer";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${plusJakarta.variable} font-sans antialiased`}>
        <Providers>
          <IdleTimer />
          {children}
        </Providers>
      </body>
    </html>
  );
}
