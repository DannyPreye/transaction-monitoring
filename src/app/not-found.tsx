import { LinkButton } from "@/components/parts";
import { Wrong } from "@/components/wrong";

export const metadata = { title: "Not found" };
export default function NotFound() {
  return (
    <main>
      <Wrong
        icon="search"
        title="There is nothing here"
        actions={<LinkButton href="/">Go to the dashboard</LinkButton>}
      >
        This page does not exist, or it belongs to a company you do not have access to.
      </Wrong>
    </main>
  );
}
