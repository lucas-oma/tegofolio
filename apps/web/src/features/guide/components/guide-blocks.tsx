// SPDX-License-Identifier: AGPL-3.0-only
import { assertNever } from "@tego/core";
import { useTranslations } from "next-intl";

import { Link } from "../../../i18n/navigation";
import { type GuideBlock, type GuideInline } from "../guide-types";

const linkClass = "font-medium text-brand-foreground underline underline-offset-4";

/** The guide's text with the app's own type and colors. */
export function GuideBlocks({ blocks }: { readonly blocks: readonly GuideBlock[] }) {
  return blocks.map((block, index) => <Block key={index} block={block} />);
}

function Block({ block }: { readonly block: GuideBlock }) {
  switch (block.type) {
    case "paragraph":
      return (
        <p>
          <Inlines inlines={block.children} />
        </p>
      );
    case "subheading":
      return (
        <h2 id={block.id} className="mt-6 scroll-mt-6 font-serif text-insight font-medium">
          {block.text}
        </h2>
      );
    case "list": {
      const items = block.items.map((item, index) => (
        <li key={index} className="space-y-2 pl-1">
          <GuideBlocks blocks={item} />
        </li>
      ));
      const className = "flex flex-col gap-2 pl-5 marker:text-muted-foreground";
      return block.isOrdered ? (
        <ol className={`list-decimal ${className}`}>{items}</ol>
      ) : (
        <ul className={`list-disc ${className}`}>{items}</ul>
      );
    }
    case "table":
      return (
        // Focusable, so a wide table can also be scrolled with the keyboard.
        <div tabIndex={0} className="overflow-x-auto rounded-lg bg-card shadow-card">
          <table className="w-full min-w-md text-left text-sm">
            <thead>
              <tr className="border-b border-border">
                {block.header.map((cell, index) => (
                  <th key={index} scope="col" className="px-4 py-3 font-semibold">
                    <Inlines inlines={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-border align-top last:border-0">
                  {row.map((cell, index) => (
                    <td key={index} className="px-4 py-3">
                      <Inlines inlines={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    default:
      return assertNever(block);
  }
}

function Inlines({ inlines }: { readonly inlines: readonly GuideInline[] }) {
  return inlines.map((inline, index) => <Inline key={index} inline={inline} />);
}

function Inline({ inline }: { readonly inline: GuideInline }) {
  const t = useTranslations("coverage");
  switch (inline.type) {
    case "text":
      return inline.text;
    case "strong":
      return (
        <strong className="font-semibold">
          <Inlines inlines={inline.children} />
        </strong>
      );
    case "emphasis":
      return (
        <em>
          <Inlines inlines={inline.children} />
        </em>
      );
    case "code":
      return <code className="rounded-sm bg-muted px-1 font-mono text-sm">{inline.text}</code>;
    case "unconfirmed":
      return (
        <span className="rounded-full bg-uncovered-soft px-2 py-0.5 text-meta whitespace-nowrap text-uncovered-foreground">
          {t("unconfirmed")}
        </span>
      );
    case "link":
      return inline.href.startsWith("/") ? (
        <Link href={inline.href} className={linkClass}>
          <Inlines inlines={inline.children} />
        </Link>
      ) : (
        <a href={inline.href} target="_blank" rel="noreferrer" className={linkClass}>
          <Inlines inlines={inline.children} />
        </a>
      );
    default:
      return assertNever(inline);
  }
}
