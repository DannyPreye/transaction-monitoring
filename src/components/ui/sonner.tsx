"use client"

import { CircleCheckIcon, TriangleAlertIcon } from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

/** Short messages in a corner, dark like the frame, wherever the person has moved to. */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      position="bottom-center"
      offset={24}
      mobileOffset={{ bottom: 140 }}
      icons={{
        success: <CircleCheckIcon className="size-4.5 text-foam" />,
        error: <TriangleAlertIcon className="size-4.5 text-risk-night" />,
      }}
      style={
        {
          "--normal-bg": "var(--color-deep)",
          "--normal-text": "#fff",
          "--normal-border": "var(--color-deep)",
          "--border-radius": "var(--radius)",
          "--width": "400px",
          fontFamily: "var(--font-sans)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
