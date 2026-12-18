import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "KilaKitu | Genuine Electronics & Tech Store Kenya",
    template: "%s | KilaKitu",
  },
  description:
    "KilaKitu online storefront — genuine phones, laptops, TVs, and electronics with verified warranties, transparent delivery fees, and secure handover PINs.",
  icons: {
    icon: [{ url: "/favicon.png", type: "image/png" }],
    shortcut: "/favicon.png",
    apple: "/favicon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${jakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="font-sans bg-white text-neutral-950 antialiased selection:bg-[#C81E2B] selection:text-white overflow-x-hidden min-h-screen flex flex-col">
        {children}
      </body>
    </html>
  );
}
