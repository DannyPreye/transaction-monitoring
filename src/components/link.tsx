import NextLink from "next/link";

/**
 * A link inside the app. Every page is drawn fresh for the person who asks, so nothing useful can be loaded ahead. Next
 * would still send dozens of empty requests for each page, and on a slow connection those delay the real one.
 */
const Link = (props: React.ComponentProps<typeof NextLink>) => <NextLink prefetch={false} {...props} />;
export default Link;
