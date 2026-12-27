"use client";
import "./globals.css";
import { Button } from "@/components/ui/button";
import { Wrong } from "@/components/wrong";

export default function Problem({ retry }: { error: Error; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>Something went wrong | Waterline</title>
        <Wrong icon="alert" title="Waterline did not load" actions={<Button onClick={retry}>Try again</Button>}>
          Nothing was changed. Please try again in a moment.
        </Wrong>
      </body>
    </html>
  );
}
