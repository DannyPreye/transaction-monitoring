"use client";
import { Icon } from "./icons";
import { Button } from "./ui/button";

export const PrintButton = () => (
  <Button onClick={() => window.print()}>
    <Icon name="print" />
    Print or save as PDF
  </Button>
);
