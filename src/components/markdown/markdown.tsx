import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import supersub from 'remark-supersub';
import ReactMarkdown, { Components } from 'react-markdown';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import styles from './markdown.module.css';
import rehypeRaw from 'rehype-raw';
import SpoilerTooltip from '../spoiler-tooltip';
import { isSeeditLink, transformSeeditLinkToInternal, preprocessSeeditPatterns } from '../../lib/utils/url-utils';
import type { KnownDirectoryCodes } from '../../lib/utils/directory-codes';
import { useDirectoryRegistry } from '../../hooks/use-directory-registry';
import { getPostOptionResults, type PostOptionResultsInput } from '../../lib/utils/post-option-results';
import FivechanQuote from './fivechan-quote';
import ImageLinkPreview from './image-link-preview';
import { parseFivechanQuoteHref, preprocessFivechanQuoteLines } from './fivechan-quote-utils';

interface MarkdownProps {
  content: string;
  previewImageLinks?: boolean;
  enableFivechanQuotes?: boolean;
  // 5chan number of the comment this content replies to. Pass it only when that parent is rendered right above the
  // content, so a 5chan quote that merely points at the parent can be dropped (see preprocessFivechanQuoteLines).
  parentNumber?: number;
  // The comment's 5chan fortune and dice context (getCommentPostOptions). Its markers are hidden and its results
  // shown as 5chan shows them: the dice roll before the comment, the fortune after it in the fortune's color.
  postOptions?: PostOptionResultsInput;
  quotedCids?: string[];
}

type ExtendedComponents = Partial<Components> & {
  spoiler?: React.ComponentType<{ children?: React.ReactNode }>;
  a?: React.ComponentType<{ children?: React.ReactNode; href?: string }>;
  img?: React.ComponentType<{ src?: string; alt?: string }>;
  video?: React.ComponentType<{ src?: string }>;
  iframe?: React.ComponentType<{ src?: string }>;
  source?: React.ComponentType<{ src?: string }>;
};

const MAX_LENGTH_FOR_GFM = 10000; // remarkGfm lags with large content
const EMPTY_QUOTED_CIDS: string[] = [];

const spoilerTransform = () => (tree: any) => {
  const visit = (node: any) => {
    if (node.tagName === 'spoiler') {
      node.tagName = 'span';
      node.properties = node.properties || {};
      node.properties.className = 'spoilertext';
    }

    if (node.children) {
      node.children.forEach(visit);
    }
  };

  if (tree.children) {
    tree.children.forEach(visit);
  }
};

const SpoilerText = ({ children }: { children: React.ReactNode }) => {
  const [revealed, setRevealed] = useState(false);

  return (
    <SpoilerTooltip content='Reveal spoiler' showTooltip={!revealed}>
      <span className={revealed ? 'spoilerTextRevealed' : 'spoilerText'} onClick={() => setRevealed(true)}>
        {children}
      </span>
    </SpoilerTooltip>
  );
};

// Offer previews only for common image formats at direct HTTPS addresses, outside local and literal IP hosts.
const getImagePreviewHost = (href: string) => {
  if (!href.startsWith('https://')) return;
  try {
    const { hostname, username, password, port, pathname } = new URL(href);
    if (username || password || port || !hostname.includes('.') || /\.(?:\d+|local|localhost|internal)?$/i.test(hostname)) return;
    if (/\.(?:avif|apng|gif|jpe?g|png|webp)$/i.test(pathname)) return hostname;
  } catch {
    // Keep an invalid link as text without a preview.
  }
};

// Stable renderers let an open image keep its DOM node when the post or directory data refreshes.
const LinkOptions = React.createContext<{
  enableFivechanQuotes: boolean;
  quotedCids: string[];
  knownDirectoryCodes: KnownDirectoryCodes;
  previewImageLinks: boolean;
}>({ enableFivechanQuotes: false, quotedCids: EMPTY_QUOTED_CIDS, knownDirectoryCodes: { codes: [], settled: false }, previewImageLinks: false });

const MarkdownLink = ({ children, href }: { children?: React.ReactNode; href?: string }) => {
  const { enableFivechanQuotes, quotedCids, knownDirectoryCodes, previewImageLinks } = React.useContext(LinkOptions);
  if (!href) {
    return <span>{children}</span>;
  }

  const fivechanQuoteReference = enableFivechanQuotes ? parseFivechanQuoteHref(href) : undefined;
  if (fivechanQuoteReference) {
    return <FivechanQuote quotedCids={quotedCids} reference={fivechanQuoteReference} />;
  }

  // Check if this is a valid seedit link that should be handled internally
  if (isSeeditLink(href)) {
    const internalPath = transformSeeditLinkToInternal(href, knownDirectoryCodes);
    if (internalPath) {
      // Check if the link text should be replaced with the internal path
      let shouldReplaceText = false;

      if (typeof children === 'string') {
        shouldReplaceText = children === href || children.trim() === href.trim();
      } else if (Array.isArray(children) && children.length === 1 && typeof children[0] === 'string') {
        shouldReplaceText = children[0] === href || children[0].trim() === href.trim();
      }

      // For display purposes, remove leading slash from paths like "/s/something"
      let displayText: React.ReactNode = children;
      if (shouldReplaceText && internalPath.startsWith('/s/')) {
        displayText = internalPath.substring(1); // Remove leading slash
      } else if (shouldReplaceText) {
        displayText = internalPath;
      }

      return <Link to={internalPath}>{displayText}</Link>;
    } else {
      console.warn('Failed to transform seedit link to internal path:', href);
      return <Link to={href}>{children}</Link>;
    }
  }

  // Handle hash routes and internal patterns (including routes that start with /#/)
  if (href.startsWith('#/') || href.startsWith('/#/') || href.startsWith('/s/') || href.match(/^\/s\/[^/]+(\/comments\/[^/]+)?$/)) {
    return <Link to={href}>{children}</Link>;
  }

  // External links
  const previewHost = previewImageLinks && children === href && getImagePreviewHost(href);
  return (
    <>
      <a href={href} target='_blank' rel='noopener noreferrer'>
        {children}
      </a>
      {previewHost && <ImageLinkPreview key={href} href={href} host={previewHost} />}
    </>
  );
};

const markdownComponents = {
  a: MarkdownLink,
  p: ({ children }: { children?: React.ReactNode }) => {
    const isEmpty =
      !children || (Array.isArray(children) && children.every((child) => child === null || child === undefined || (typeof child === 'string' && child.trim() === '')));

    return !isEmpty && <p>{children}</p>;
  },
  img: ({ src, alt }: { src?: string; alt?: string }) => {
    const displayText = src || alt || 'image';
    return <span>{displayText}</span>;
  },
  video: ({ src }: { src?: string }) => <span>{src}</span>,
  iframe: ({ src }: { src?: string }) => <span>{src}</span>,
  source: ({ src }: { src?: string }) => <span>{src}</span>,
  spoiler: ({ children }: { children?: React.ReactNode }) => <SpoilerText>{children}</SpoilerText>,
} as ExtendedComponents;

const Markdown = ({ content, previewImageLinks = false, enableFivechanQuotes = false, parentNumber, postOptions, quotedCids = EMPTY_QUOTED_CIDS }: MarkdownProps) => {
  const { cid, directoryCode, isEdited = false, timestamp } = postOptions ?? {};
  // Links to directories published after this build resolve once their codes load.
  const { codes: directoryCodes, settled: directoryCodesSettled } = useDirectoryRegistry();
  const knownDirectoryCodes = useMemo(() => ({ codes: directoryCodes, settled: directoryCodesSettled }), [directoryCodes, directoryCodesSettled]);
  const linkOptions = useMemo(
    () => ({ enableFivechanQuotes, quotedCids, knownDirectoryCodes, previewImageLinks }),
    [enableFivechanQuotes, quotedCids, knownDirectoryCodes, previewImageLinks],
  );
  const {
    content: visibleContent,
    diceText,
    fortune,
  } = useMemo(
    () => (directoryCode ? getPostOptionResults({ content, cid, directoryCode, isEdited, timestamp }) : { content, diceText: undefined, fortune: undefined }),
    [content, cid, directoryCode, isEdited, timestamp],
  );

  // Preprocess content to convert plain text seedit patterns to markdown links
  const preprocessedContent = useMemo(
    () => preprocessSeeditPatterns(enableFivechanQuotes ? preprocessFivechanQuoteLines(visibleContent, parentNumber) : visibleContent, knownDirectoryCodes),
    [visibleContent, enableFivechanQuotes, parentNumber, knownDirectoryCodes],
  );

  const remarkPlugins: any[] = [[supersub]];

  if (preprocessedContent && preprocessedContent.length <= MAX_LENGTH_FOR_GFM) {
    remarkPlugins.push([remarkGfm, { singleTilde: false }]);
  }

  remarkPlugins.push([spoilerTransform]);

  const customSchema = useMemo(
    () => ({
      ...defaultSchema,
      tagNames: [...(defaultSchema.tagNames || []), 'span', 'spoiler'],
      attributes: {
        ...defaultSchema.attributes,
        span: ['className'],
        spoiler: [],
      },
    }),
    [],
  );

  return (
    <span className={styles.markdown}>
      {diceText && (
        <p>
          <strong>{diceText}</strong>
        </p>
      )}
      {/* Reset revealed spoilers and open previews when a row receives a different body. */}
      <LinkOptions.Provider value={linkOptions} key={content}>
        <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={[[rehypeRaw as any], [rehypeSanitize as any, customSchema]]} components={markdownComponents}>
          {preprocessedContent}
        </ReactMarkdown>
      </LinkOptions.Provider>
      {fortune && (
        <p style={{ color: fortune.color }}>
          <strong>Your fortune: {fortune.text}</strong>
        </p>
      )}
    </span>
  );
};

export default React.memo(Markdown);
