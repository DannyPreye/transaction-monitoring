import type { Entry } from "@/lib/ledger";
import { categoryShares, shares } from "@/lib/shares";
import { ShareList } from "./share-list";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

/** What money went on, or where it came from: by category, or by the name or purpose in the bank's emails. */
export function SpentOn({
  title,
  entries,
  type,
  company,
}: {
  title: string;
  entries: Entry[];
  type: "credit" | "debit";
  company: string;
}) {
  return (
    <Tabs defaultValue="category" asChild>
      <Card className="gap-4">
        <CardHeader>
          <CardTitle asChild>
            <h2>{title}</h2>
          </CardTitle>
          <CardAction>
            <TabsList aria-label={`${title}, sorted by`}>
              <TabsTrigger value="category" className="px-2.5">
                Category
              </TabsTrigger>
              <TabsTrigger value="name" className="px-2.5">
                Name
              </TabsTrigger>
            </TabsList>
          </CardAction>
        </CardHeader>
        <CardContent>
          <TabsContent value="category">
            <ShareList shares={categoryShares(entries, type)} type={type} company={company} most={9} />
          </TabsContent>
          <TabsContent value="name">
            <ShareList shares={shares(entries, type)} type={type} company={company} />
            <p className="mt-3 text-meta text-muted-foreground">
              Where the bank gave a purpose but no name, the purpose is shown.
            </p>
          </TabsContent>
        </CardContent>
      </Card>
    </Tabs>
  );
}
