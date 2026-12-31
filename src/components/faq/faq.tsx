import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HashLink } from 'react-router-hash-link';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { Capacitor } from '@capacitor/core';
import { useCreatesOnDefaultHost } from '../../hooks/use-forge-hosting';
import useIsMobile from '../../hooks/use-is-mobile';
import { getDisplayAddress } from '../../lib/utils/address-utils';
import { DIRECTORY_INDEX_PATH } from '../../lib/utils/community-route-utils';
import pageStyles from '../static-page';
import styles from './faq.module.css';

const isAndroid = Capacitor.getPlatform() === 'android';

/** Class names for the FAQ's page, contents box and getting-started list; each interface styles the same text. */
export interface FAQClasses {
  page: string;
  toc: string;
  list: string;
}

// the sidebar passes its Footer here on the mobile home about page so the version links render below the FAQ
type FAQProps = { footer?: ReactNode; classes?: FAQClasses };

const FAQ = ({ footer, classes }: FAQProps) => {
  const account = useAccount();
  const isMobile = useIsMobile();
  const hasDefaultHost = useCreatesOnDefaultHost();
  const { page, toc, list } = classes ?? { page: pageStyles.about, toc: isMobile ? pageStyles.tocMobile : pageStyles.toc, list: styles.gettingStartedList };

  return (
    <>
      <div className={page}>
        <nav className={toc} aria-label='About page contents'>
          <strong>On this page</strong>
          <ul>
            <li>
              <HashLink to='/about#newUsers'>Getting started</HashLink>
            </li>
            <li>
              <HashLink to='/about#whatIsSeedit'>What is Seedit?</HashLink>
            </li>
            <li>
              <HashLink to='/about#createCommunity'>How do I create a community?</HashLink>
            </li>
            <li>
              <HashLink to='/about#defaultList'>How can people find my community?</HashLink>
            </li>
            <li>
              <HashLink to='/about#search'>How do I search for posts?</HashLink>
            </li>
            <li>
              <HashLink to='/about#registerUsername'>Can I choose a readable account name?</HashLink>
            </li>
            <li>
              <HashLink to='/about#analytics'>Does Seedit collect analytics?</HashLink>
            </li>
            {footer && (
              <li>
                <HashLink to='/about#usefulLinks'>Useful links</HashLink>
              </li>
            )}
          </ul>
        </nav>
        <h3 id='newUsers' style={{ marginTop: '0' }}>
          Getting started
        </h3>
        {hasDefaultHost ? (
          <p>
            You can browse before you sign in. To post or create a community, sign up or log in with your Bitsocial account. Your password protects an encrypted copy of
            your account key on Forge RPC. Keep a <Link to='/settings#exportAccount'>private backup</Link> in case you forget your password. Email alone cannot restore
            your account.
          </p>
        ) : (
          <p>
            Seedit stores your account locally{' '}
            {window.electronApi?.isElectron ? 'in the desktop app' : isAndroid ? 'in the mobile app' : `in this web app at ${window.location.hostname}`}.{' '}
            <Link to='/settings#exportAccount'>Back up your account</Link> in case you change devices or lose this app's local data.
          </p>
        )}
        <ul className={list}>
          <li>
            Browse <Link to='/communities'>Communities</Link> or <Link to='/s/all'>All</Link>, search for posts or communities, or open any community directly at{' '}
            <code>/#/s/&lt;address&gt;</code>.
          </li>
          <li>Join the communities you want to see in your home feed.</li>
          <li>Read each community's rules before posting. Communities are independently operated and can set their own rules and moderators.</li>
        </ul>
        <hr />
        <h3 id='whatIsSeedit'>What is Seedit?</h3>
        <p>
          Seedit is a Reddit-style app for{' '}
          <a href='https://bitsocial.net' target='_blank' rel='noopener noreferrer'>
            Bitsocial
          </a>
          , a peer-to-peer protocol for independently owned communities. It ships with two interfaces that share the same account, subscriptions, and links: a modern
          interface by default, and a classic old.reddit-style interface available in <Link to='/settings'>settings</Link> (or at <code>old.seedit.app</code> on the web).
          Seedit does not use one central server to host every community or account. Each community publishes its own data, sets its own rules, and is reached through its
          address.
        </p>
        <p>
          Bitsocial distributes community data through peer-to-peer networking and{' '}
          <a href='https://ipfs.tech' target='_blank' rel='noopener noreferrer'>
            IPFS
          </a>
          . Posts and comments are not stored on a blockchain. Optional readable <code>.bso</code> addresses use the Bitsocial name registry.
        </p>
        <p>
          There is no central authority or complete registry of every Bitsocial community or user. Anyone can create a community and share its address privately or
          publicly. Seedit is free and open source software under the GPL-3.0-or-later license; you can{' '}
          <a href='https://github.com/bitsocialnet/seedit' target='_blank' rel='noopener noreferrer'>
            view its source code on GitHub
          </a>
          .
        </p>
        <hr />
        <h3 id='createCommunity'>How do I create a community?</h3>
        {hasDefaultHost && (
          <>
            <p>
              Open <Link to='/communities/create'>Create community</Link>. Choose a topic and enter a title. By default you can share the new community directly. To apply
              for a short route, select a directory and review its rules. After creation, follow the link to submit your proposal on GitHub.
            </p>
            <p>
              Forge RPC keeps your community online while your device is off. Hosting is free up to your account limit. In Community Settings, download the private
              community key on the device where you created it. Sign in to Forge RPC and choose Export to save the data. Keep both files safe. To move, import your
              community data on another node and use the key to point the address at the new node.
            </p>
          </>
        )}
        <p>
          {hasDefaultHost ? 'To run your own node, use ' : 'You can create communities on your own node with '}
          <a href='https://github.com/bitsocialnet/seedit/releases/latest' target='_blank' rel='noopener noreferrer'>
            Seedit desktop
          </a>{' '}
          or{' '}
          <a href='https://github.com/bitsocialnet/bitsocial-cli' target='_blank' rel='noopener noreferrer'>
            bitsocial-cli
          </a>
          . <HashLink to='/settings/advanced#fullNodeRpc'>Connect Seedit to your node</HashLink> to create and manage communities on it.
        </p>
        <hr />
        <h3 id='defaultList'>How can people find my community?</h3>
        <p>
          Share its link (<code>/#/s/&lt;address&gt;</code>) or exact address so people can open it directly, and links to posts keep using the same address. Community
          addresses also appear with posts and in user profiles, so people can follow them back to the community.
        </p>
        <p>
          Seedit also has default communities and short <code>s/</code> directory routes for public discovery. You can{' '}
          <Link to={DIRECTORY_INDEX_PATH}>inspect the current directories and their candidates</Link>, and holders of <Link to='/gold'>Seedit Gold</Link> vote on each
          directory&apos;s page: the short route opens the community with the most votes. A directory without votes and the default community list follow the lists
          published in{' '}
          <a href='https://github.com/bitsocialnet/lists' target='_blank' rel='noopener noreferrer'>
            bitsocialnet/lists
          </a>
          , where proposals for them are made.
        </p>
        <hr />
        <h3 id='search'>How do I search for posts?</h3>
        <p>
          Use the search box to find communities, posts, and replies. Post and reply search is powered by an archive indexer (by default{' '}
          <a href='https://seeditarchive.org' target='_blank' rel='noopener noreferrer'>
            seeditarchive.org
          </a>
          ), and results can be narrowed by sort order, time range, NSFW visibility, or query prefixes such as <code>community:</code>, <code>author:</code>,{' '}
          <code>site:</code>, <code>url:</code>, <code>self:</code>, and <code>selftext:</code>. Because there is no central registry of every Bitsocial community, search
          only covers public communities crawled by the indexer rather than private or unindexed communities.
        </p>
        <hr />
        <h3 id='registerUsername'>Can I choose a readable account name?</h3>
        <p>
          You can set a <Link to='/settings#displayName'>display name</Link>, but your account still has an underlying address such as u/
          {getDisplayAddress(account?.author?.shortAddress || '')}. For a unique readable address, you can{' '}
          <HashLink to='/settings#cryptoAddress'>connect a .bso name you own</HashLink>. Seedit uses the Bitsocial name registry for <code>.bso</code> names and displays
          addresses with their recorded suffix, including legacy <code>.eth</code> addresses.
        </p>
        <hr />
        <h3 id='analytics'>Does Seedit collect analytics?</h3>
        <p>
          Only <code>seedit.app</code> does, using cookieless Vercel Web Analytics. It counts page views by page type and, for communities in Seedit's directories, by
          directory; other community addresses, post IDs, user addresses, search text and settings sections are removed before anything is sent. It also counts failed
          post and reply attempts without noting the community, and never records successful posts or what you write. The desktop and Android apps and the other mirrors
          send no analytics.
        </p>
      </div>
      {footer && (
        <>
          <hr />
          <div id='usefulLinks' className={styles.aboutFooter}>
            {footer}
          </div>
        </>
      )}
    </>
  );
};

export default FAQ;
