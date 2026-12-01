import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Gestao do Motoclube",
  description: "Painel administrativo do motoclube com frontend Next.js e API Express.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning><body suppressHydrationWarning>{children}</body></html>
  );
}