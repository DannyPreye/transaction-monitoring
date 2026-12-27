import { Icon, type IconName } from "./icons";

/** A page that could not be shown, with what to do about it. */
export const Wrong = ({
  icon,
  title,
  children,
  actions,
}: {
  icon: IconName;
  title: string;
  children: React.ReactNode;
  actions: React.ReactNode;
}) => (
  <div className="mx-auto grid max-w-md justify-items-center gap-4 px-6 py-[14vh] text-center">
    <Icon name={icon} size={34} className="text-input" />
    <h1>{title}</h1>
    <p className="text-muted-foreground">{children}</p>
    <div className="mt-2 flex flex-wrap justify-center gap-2.5">{actions}</div>
  </div>
);
