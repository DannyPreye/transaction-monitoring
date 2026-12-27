"use client";
import { LinkButton } from "@/components/parts";
import { Button } from "@/components/ui/button";
import { Wrong } from "@/components/wrong";

export default function Problem({ retry }: { error: Error; retry: () => void }) {
  return (
    <Wrong
      icon="alert"
      title="This page did not load"
      actions={
        <>
          <Button onClick={retry}>Try again</Button>
          <LinkButton href="/" variant="outline">
            Go to the overview
          </LinkButton>
        </>
      }
    >
      Nothing was changed. It is often a short break in the connection, so trying again usually works.
    </Wrong>
  );
}
