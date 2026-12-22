import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HashLink } from 'react-router-hash-link';
import { DIRECTORY_INDEX_PATH } from '../../lib/utils/community-route-utils';

export interface GoldFaqClasses {
  page: string;
  toc: string;
  notice: string;
  goldName: string;
}

interface GoldFaqProps {
  classes: GoldFaqClasses;
  /** A gold contract is configured, so the page describes gold as it is sold instead of as it is planned. */
  onSale?: boolean;
  /** The purchase box, shown under the notice. */
  children?: ReactNode;
}

/** What seedit gold is, or will be while it is not on sale, styled by the interface that shows it. */
const GoldFaq = ({ classes, onSale = false, children }: GoldFaqProps) => (
  <div className={classes.page}>
    {onSale ? (
      <div className={classes.notice}>
        <span className={classes.goldName}>seedit gold</span> is a supporter subscription. Gold holders publish without solving a challenge on communities whose owners
        accept gold, and can vote on <Link to={DIRECTORY_INDEX_PATH}>directory pages</Link> where voting with gold is open; each directory page says whether it is.
        Checkout is crypto only.
      </div>
    ) : (
      <div className={classes.notice}>
        <span className={classes.goldName}>seedit gold</span> is a planned yearly supporter subscription. It is <strong>not available yet</strong>: there is nothing to
        buy, activate, or renew today. When it launches, gold holders will publish without solving a challenge on communities that support the gold challenge, and will be
        eligible to vote on <Link to={DIRECTORY_INDEX_PATH}>directory pages</Link>. Checkout will be crypto only.
      </div>
    )}
    {children}
    <ul className={classes.toc}>
      <li>
        <HashLink to='/gold#whatIsGold'>What is seedit gold?</HashLink>
      </li>
      <li>
        <HashLink to='/gold#available'>Is it available now?</HashLink>
      </li>
      <li>
        <HashLink to='/gold#publishing'>How does frictionless publishing work?</HashLink>
      </li>
      <li>
        <HashLink to='/gold#directoryVoting'>What is directory vote eligibility?</HashLink>
      </li>
      <li>
        <HashLink to='/gold#whatItIsNot'>What does gold not do?</HashLink>
      </li>
      <li>
        <HashLink to='/gold#pricing'>{onSale ? 'How much does it cost?' : 'How much will it cost?'}</HashLink>
      </li>
      <li>
        <HashLink to='/gold#payment'>{onSale ? 'How does payment work?' : 'How will payment work?'}</HashLink>
      </li>
      <li>
        <HashLink to='/gold#nft'>How does the NFT work?</HashLink>
      </li>
      <li>
        <HashLink to='/gold#proceeds'>Where do the proceeds go?</HashLink>
      </li>
      <li>
        <HashLink to='/gold#needGold'>Do I need it to browse or post?</HashLink>
      </li>
    </ul>
    <h3 id='whatIsGold' style={{ marginTop: '0' }}>
      What is seedit gold?
    </h3>
    <p>
      {onSale
        ? 'Seedit gold is a supporter subscription for people who want to fund Seedit directly. It unlocks two things: '
        : 'Seedit gold is an upcoming supporter subscription for people who want to fund Seedit directly. When it launches, it will unlock two things: '}
      publishing without solving a challenge on communities that support the gold challenge, and eligibility to vote on the{' '}
      <Link to={DIRECTORY_INDEX_PATH}>community directory pages</Link>
      {onSale && ', where voting with gold is open'}.
    </p>
    <hr />
    <h3 id='available'>Is it available now?</h3>
    {onSale ? (
      <p>
        Yes. You can buy or renew it <HashLink to='/gold#buy'>on this page</HashLink> with a browser wallet. Gold is issued to your Seedit account, whichever wallet pays
        for it, and it expires unless it is renewed. An account that still has Seedit's older built-in wallet cannot buy it yet; the purchase box says so if yours does.
      </p>
    ) : (
      <p>
        No. This page exists so the future seedit gold route is already in place and the idea is documented, but there is no purchase, activation, or renewal flow yet.
        Nothing on Seedit is gated behind gold today.
      </p>
    )}
    <hr />
    <h3 id='publishing'>How does frictionless publishing work?</h3>
    <p>
      Seedit has no servers and no admins, so communities protect themselves from spam by asking publishers to solve a challenge before a post or reply is accepted, such
      as a captcha or a similar verification. Community owners choose which challenges their community uses. On communities that enable the gold challenge, a valid gold
      subscription is accepted in place of solving that challenge, so publishing goes through without the extra step.
      <br />
      <br />
      This is a per-community setting, not a global bypass. {onSale && 'No community accepts gold by default: its owner has to set that up. '}A community that does not
      enable the gold challenge keeps asking every publisher, gold holders included.
    </p>
    <hr />
    <h3 id='directoryVoting'>What is directory vote eligibility?</h3>
    <p>
      Each <Link to={DIRECTORY_INDEX_PATH}>directory page</Link> lists the communities that compete for a short s/ route. Where voting with gold is open, an account that
      holds gold can cast one vote per directory, and votes order that page and name its winner. The s/ routes and the default community list do not follow votes: they
      follow the directory lists published in{' '}
      <a href='https://github.com/bitsocialnet/lists' target='_blank' rel='noopener noreferrer'>
        bitsocialnet/lists
      </a>
      . Directory voting is meant as a governance signal, not a final override: the direction is to keep it aligned with BSO holders and existing safeguards rather than
      handing control to subscribers.
    </p>
    <hr />
    <h3 id='whatItIsNot'>What does gold not do?</h3>
    <p>
      Gold does not grant moderation powers, community ownership, or any way to ignore the rules of a community you post in. It does not bypass bans or moderation
      decisions, and it does not give a vote more weight inside a community's own feed. Each community still sets and enforces its own rules, and your account remains
      yours: gold is attached to {onSale ? "your account's address, not to the wallet that pays for it," : 'the address you buy it with'} and changes nothing about how
      your account is stored on your device.
    </p>
    <hr />
    <h3 id='pricing'>{onSale ? 'How much does it cost?' : 'How much will it cost?'}</h3>
    {onSale ? (
      <p>
        The plans on sale are listed <HashLink to='/gold#buy'>where you buy it</HashLink>, each with its price. Prices are set in US dollars and paid in ETH at the
        exchange rate at the time of payment.
      </p>
    ) : (
      <p>
        The planned pricing is a simple structure: $30 for 1 year, or $60 for 3 years. That is about $1.67 per month at the 3 year rate, or less than a single 20oz bottle
        of soda. Pricing is not final until gold actually launches.
      </p>
    )}
    <hr />
    <h3 id='payment'>{onSale ? 'How does payment work?' : 'How will payment work?'}</h3>
    {onSale ? (
      <p>
        Seedit gold is sold through a crypto-only checkout: you pay in ETH with a browser wallet. Credit cards, PayPal, and other fiat payment methods are not accepted.
      </p>
    ) : (
      <p>Seedit gold will be sold through a crypto-only checkout when it becomes available. Credit cards, PayPal, and other fiat payment methods will not be accepted.</p>
    )}
    <hr />
    <h3 id='nft'>How does the NFT work?</h3>
    <p>
      {onSale
        ? 'Seedit gold is a non-transferable NFT under the hood, issued by the open source '
        : 'Seedit gold will be an NFT under the hood, powered by the open source '}
      <a href='https://github.com/bitsocialnet/mintpass' target='_blank' rel='noopener noreferrer'>
        MintPass
      </a>{' '}
      {onSale
        ? 'contract. It counts only until its expiry date, and buying again before or after that date renews it. '
        : 'service. The gold challenge will only accept NFTs minted within the last year, so an NFT older than one year counts as expired until it is renewed or replaced. '}
      Because the credential lives on chain rather than being tied to an IP address, VPNs, proxies, and changing networks do not affect it.
    </p>
    <hr />
    <h3 id='proceeds'>Where do the proceeds go?</h3>
    <p>
      Net proceeds from seedit gold are intended to support the continued development and operation of Seedit, including compensating core contributors and covering
      infrastructure and other project costs. Any future allocation to buying or burning BSO will be disclosed separately before it takes effect. Purchases are public
      on-chain transactions, so assume the wallet activity of a purchase can be seen by anyone.
    </p>
    <hr />
    <h3 id='needGold'>Do I need it to browse or post?</h3>
    <p>
      No. Seedit is free and open source, and it stays that way. You can browse, subscribe, vote, and post without gold. Gold is for supporting Seedit and for the two
      specific benefits above. If you just want to get started, read the <Link to='/about'>FAQ</Link> instead.
    </p>
  </div>
);

export default GoldFaq;
