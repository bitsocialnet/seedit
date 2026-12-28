import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HashLink } from 'react-router-hash-link';
import { GOLD_PAYOUT_ADDRESS } from '../../lib/gold-deployment-id';
import { DIRECTORY_INDEX_PATH } from '../../lib/utils/community-route-utils';

export interface GoldFaqClasses {
  page: string;
  toc: string;
  notice: string;
  goldName: string;
}

interface GoldFaqProps {
  classes: GoldFaqClasses;
  /** The purchase box, shown under the notice. */
  children?: ReactNode;
}

/** What seedit gold is, styled by the interface that shows it. */
const GoldFaq = ({ classes, children }: GoldFaqProps) => (
  <div className={classes.page}>
    <div className={classes.notice}>
      <span className={classes.goldName}>seedit gold</span> is a supporter subscription. Gold holders publish without solving a challenge on communities whose owners
      accept gold, and can vote on <Link to={DIRECTORY_INDEX_PATH}>directory pages</Link> where voting with gold is open; each directory page says whether it is. Checkout
      is crypto only.
    </div>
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
        <HashLink to='/gold#pricing'>How much does it cost?</HashLink>
      </li>
      <li>
        <HashLink to='/gold#payment'>How does payment work?</HashLink>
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
      Seedit gold is a supporter subscription for people who want to fund Seedit directly. It unlocks two things: publishing without solving a challenge on communities
      that support the gold challenge, and eligibility to vote on the <Link to={DIRECTORY_INDEX_PATH}>community directory pages</Link>, where voting with gold is open.
    </p>
    <hr />
    <h3 id='available'>Is it available now?</h3>
    <p>
      Yes. You can buy or renew it <HashLink to='/gold#buy'>on this page</HashLink> with a browser wallet. Gold is issued to your Seedit account, whichever wallet pays
      for it, and it expires unless it is renewed. An account that still has Seedit's older built-in wallet cannot buy it yet; the purchase box says so if yours does.
    </p>
    <hr />
    <h3 id='publishing'>How does frictionless publishing work?</h3>
    <p>
      Seedit has no servers and no admins, so communities protect themselves from spam by asking publishers to solve a challenge before a post or reply is accepted, such
      as a captcha or a similar verification. Community owners choose which challenges their community uses. On communities that enable the gold challenge, a valid gold
      subscription is accepted in place of solving that challenge, so publishing goes through without the extra step.
      <br />
      <br />
      This is a per-community setting, not a global bypass. No community accepts gold by default: its owner has to set that up. A community that does not enable the gold
      challenge keeps asking every publisher, gold holders included.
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
      yours: gold is attached to your account's address, not to the wallet that pays for it, and changes nothing about how your account is stored on your device.
    </p>
    <hr />
    <h3 id='pricing'>How much does it cost?</h3>
    <p>
      The plans on sale are listed <HashLink to='/gold#buy'>where you buy it</HashLink>, each with its price. Prices are set in US dollars and paid in ETH at the exchange
      rate at the time of payment.
    </p>
    <hr />
    <h3 id='payment'>How does payment work?</h3>
    <p>
      Seedit gold is sold through a crypto-only checkout: you pay in ETH with a browser wallet. Credit cards, PayPal, and other fiat payment methods are not accepted.
    </p>
    <hr />
    <h3 id='nft'>How does the NFT work?</h3>
    <p>
      Seedit gold is a non-transferable NFT under the hood, issued by the open source{' '}
      <a href='https://github.com/bitsocialnet/mintpass' target='_blank' rel='noopener noreferrer'>
        MintPass
      </a>{' '}
      contract. It counts only until its expiry date, and buying again before or after that date renews it. Because the credential lives on chain rather than being tied
      to an IP address, VPNs, proxies, and changing networks do not affect it.
    </p>
    <hr />
    <h3 id='proceeds'>Where do the proceeds go?</h3>
    <p>
      Net proceeds from seedit gold are intended to support the continued development and operation of Seedit, including compensating core contributors and covering
      infrastructure and other project costs. Each payment goes straight from the contract to{' '}
      <a href={`https://etherscan.io/address/${GOLD_PAYOUT_ADDRESS}`} target='_blank' rel='noopener noreferrer' style={{ overflowWrap: 'anywhere' }}>
        {GOLD_PAYOUT_ADDRESS}
      </a>
      , a multisig wallet on Ethereum controlled by Bitsocial&apos;s core developers, not by Bitsocial Forge. Every Bitsocial pass pays into the same wallet. Any future
      allocation to buying or burning BSO will be disclosed separately before it takes effect. Purchases are public on-chain transactions, so assume the wallet activity
      of a purchase can be seen by anyone.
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
