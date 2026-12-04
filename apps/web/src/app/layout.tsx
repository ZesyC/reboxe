import type { Metadata } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import type { ReactNode } from "react";
import Link from "next/link";
import { SiteHeader } from "../features/site-header";
import "./globals.css";

const beVietnamPro = Be_Vietnam_Pro({
  display: "swap",
  subsets: ["latin", "vietnamese"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700"]
});

export const metadata: Metadata = {
  title: "Reboxe",
  description: "Sàn thanh lý nguyên kiện hàng hoàn"
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body className={`${beVietnamPro.variable} flex min-h-dvh flex-col`}>
        <a
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[var(--accent-strong)] focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg"
          href="#main-content"
        >
          Bỏ qua đến nội dung chính
        </a>
        <SiteHeader />
        <div className="grow" id="main-content" tabIndex={-1}>
          {children}
        </div>
        <footer className="border-t border-[var(--line)] bg-[var(--card)] px-2 py-4 text-center text-xs text-[var(--muted)] sm:px-4">
          <nav aria-label="Thông tin pháp lý và hỗ trợ" className="reboxe-container flex items-center justify-center gap-x-1 gap-y-1 max-sm:whitespace-nowrap sm:flex-wrap sm:gap-x-2">
            <Link className="inline-flex min-h-11 items-center hover:text-[var(--accent)] hover:underline sm:px-2" href="/legal/marketplace-rules">Quy chế sàn</Link>
            <span aria-hidden>·</span>
            <Link className="inline-flex min-h-11 items-center hover:text-[var(--accent)] hover:underline sm:px-2" href="/legal/privacy-policy">
              <span className="sr-only min-[410px]:not-sr-only">Chính sách bảo mật</span>
              <span aria-hidden className="min-[410px]:hidden">Bảo mật</span>
            </Link>
            <span aria-hidden>·</span>
            <Link className="inline-flex min-h-11 items-center hover:text-[var(--accent)] hover:underline sm:px-2" href="/legal/dispute-process">
              <span className="sr-only min-[410px]:not-sr-only">Giải quyết tranh chấp</span>
              <span aria-hidden className="min-[410px]:hidden">Tranh chấp</span>
            </Link>
            <span aria-hidden>·</span>
            <Link className="inline-flex min-h-11 items-center hover:text-[var(--accent)] hover:underline sm:px-2" href="/support">Hỗ trợ</Link>
          </nav>
        </footer>
      </body>
    </html>
  );
}
