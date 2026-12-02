/**
 * Local-dev fallback: made-up posts and addresses, used only when `EXPO_PUBLIC_SUPABASE_URL` isn't set (no database to read).
 * Every name and address here is invented, on `.example` domains that cannot exist.
 */

import type { LeadEmail, RedditLead, RedditSettings } from './types';

const MIN = 60_000;
const HOUR = 60 * MIN;
const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();

export const seedLeads = (): RedditLead[] => [
  {
    id: 'rl1', redditId: 'a1b2c3', subreddit: 'ClothingStartups', url: 'https://www.reddit.com/r/ClothingStartups/comments/a1b2c3/',
    title: 'Looking for a small-batch hoodie manufacturer (UK or EU)',
    excerpt: "Hi all, I'm launching a streetwear label and need a cut-and-sew partner who can do around 100 pieces per style. Heavyweight fleece, custom woven labels. Any recommendations before I order samples?",
    postedAt: ago(38 * MIN), score: 80, hits: ['looking for a * manufacturer', 'small batch', 'cut and sew'], status: 'new',
    brand: '', website: '', notes: '', customerId: null, foundAt: ago(20 * MIN),
  },
  {
    id: 'rl2', redditId: 'd4e5f6', subreddit: 'smallbusiness', url: 'https://www.reddit.com/r/smallbusiness/comments/d4e5f6/',
    title: 'Need a manufacturer for organic cotton tees, MOQ under 200',
    excerpt: 'We sell online and want to move from print-on-demand to our own made-to-order tees. Looking for an ethical factory, ideally one that can also do embroidery.',
    postedAt: ago(2 * HOUR), score: 70, hits: ['need a * manufacturer', 'moq'], status: 'new',
    brand: 'Willowmere', website: 'https://willowmere.example/', notes: 'Shop looks small but tidy.', customerId: null, foundAt: ago(110 * MIN),
  },
  {
    id: 'rl3', redditId: 'g7h8i9', subreddit: 'streetwearstartup', url: 'https://www.reddit.com/r/streetwearstartup/comments/g7h8i9/',
    title: 'First collection: how do I find a private label factory?',
    excerpt: 'Designing my first drop (six pieces). I have sketches but no tech packs yet. How did you find a factory that would take a small first order?',
    postedAt: ago(5 * HOUR), score: 55, hits: ['private label', 'tech pack'], status: 'contacted',
    brand: 'Northfold Apparel', website: 'https://northfold.example/', notes: 'Messaged on Reddit. Asked for a tech pack.', customerId: null, foundAt: ago(4 * HOUR),
  },
  {
    id: 'rl4', redditId: 'j1k2l3', subreddit: 'ClothingStartups', url: 'https://www.reddit.com/r/ClothingStartups/comments/j1k2l3/',
    title: 'Tech pack help: who makes jackets in small runs?',
    excerpt: 'I need quilted jackets, 60 per colour, three colours. Most factories I found want 500 minimum. Has anyone found a place that does small runs without huge sample fees?',
    postedAt: ago(9 * HOUR), score: 45, hits: ['tech pack', 'who makes'], status: 'replied',
    brand: 'Midtide', website: 'https://midtide.example/', notes: 'They replied: want a quote for 180 jackets.', customerId: null, foundAt: ago(8 * HOUR),
  },
  {
    id: 'rl5', redditId: 'm4n5o6', subreddit: 'manufacturing', url: 'https://www.reddit.com/r/manufacturing/comments/m4n5o6/',
    title: 'Anyone worked with a Nepal-based garment factory?',
    excerpt: 'Considering moving some production to Nepal for cost and lead time. Quality experiences? Shipping to the UK?',
    postedAt: ago(26 * HOUR), score: 35, hits: ['garment'], status: 'new',
    brand: '', website: '', notes: '', customerId: null, foundAt: ago(25 * HOUR),
  },
  {
    id: 'rl6', redditId: 'p7q8r9', subreddit: 'ClothingBrand', url: 'https://www.reddit.com/r/ClothingBrand/comments/p7q8r9/',
    title: 'Recommendation for an embroidery + cut and sew partner',
    excerpt: 'Need one supplier for knitwear with embroidered crests. Tired of splitting the work between two places.',
    postedAt: ago(50 * HOUR), score: 72, hits: ['cut and sew', 'recommend a * manufacturer'], status: 'customer',
    brand: 'Alder & Finch', website: 'https://alderandfinch.example/', notes: 'First order placed.', customerId: 'c1', foundAt: ago(49 * HOUR),
  },
  {
    id: 'rl7', redditId: 's1t2u3', subreddit: 'ecommerce', url: 'https://www.reddit.com/r/ecommerce/comments/s1t2u3/',
    title: 'Private label gym wear: where do I even start?',
    excerpt: 'Want to add a private label activewear line to my store. Is it better to use a trading agent or go direct to a factory?',
    postedAt: ago(74 * HOUR), score: 50, hits: ['private label', 'white label'], status: 'not_fit',
    brand: 'Kestrelwear', website: 'https://kestrelwear.example/', notes: 'Wants activewear fabric we do not stock.', customerId: null, foundAt: ago(73 * HOUR),
  },
];

export const seedEmails = (): LeadEmail[] => [
  {
    id: 'le1', email: 'hello@northfold.example', brand: 'Northfold Apparel', website: 'https://northfold.example/', sourceUrl: 'https://northfold.example/pages/contact',
    kind: 'role', sameDomain: true, socials: { instagram: 'https://www.instagram.com/northfold.example', tiktok: 'https://www.tiktok.com/@northfold.example' },
    leadId: 'rl3', doNotEmail: false, note: '', foundAt: ago(3 * HOUR),
  },
  {
    id: 'le2', email: 'sam@alderandfinch.example', brand: 'Alder & Finch', website: 'https://alderandfinch.example/', sourceUrl: 'https://alderandfinch.example/about',
    kind: 'named', sameDomain: true, socials: { instagram: 'https://www.instagram.com/alderandfinch.example' },
    leadId: 'rl6', doNotEmail: false, note: 'Founder. Prefers email to DMs.', foundAt: ago(2 * 24 * HOUR),
  },
  {
    id: 'le3', email: 'info@midtide.example', brand: 'Midtide', website: 'https://midtide.example/', sourceUrl: 'https://midtide.example/contact',
    kind: 'role', sameDomain: true, socials: { facebook: 'https://www.facebook.com/midtide.example' },
    leadId: 'rl4', doNotEmail: false, note: '', foundAt: ago(7 * HOUR),
  },
  {
    id: 'le4', email: 'orders@kestrelwear.example', brand: 'Kestrelwear', website: 'https://kestrelwear.example/', sourceUrl: 'https://kestrelwear.example/policies/refund-policy',
    kind: 'role', sameDomain: true, socials: {},
    leadId: 'rl7', doNotEmail: true, note: 'Asked to be left alone.', foundAt: ago(3 * 24 * HOUR),
  },
  {
    id: 'le5', email: 'studio.hello@mailbox.example', brand: 'Willowmere', website: 'https://willowmere.example/', sourceUrl: '',
    kind: 'free', sameDomain: false, socials: {},
    leadId: 'rl2', doNotEmail: false, note: '', foundAt: ago(90 * MIN),
  },
  {
    id: 'le6', email: 'press@willowmere.example', brand: 'Willowmere', website: 'https://willowmere.example/', sourceUrl: 'https://willowmere.example/pages/press',
    kind: 'role', sameDomain: true, socials: {},
    leadId: 'rl2', doNotEmail: false, note: '', foundAt: ago(90 * MIN),
  },
];

export const seedSettings = (): RedditSettings => ({
  subreddits: ['ClothingStartups', 'streetwearstartup', 'clothingbrandstartup', 'ClothingBrand', 'manufacturing', 'smallbusiness', 'ecommerce'],
  strong: ['looking for a * manufacturer', 'need a * manufacturer', 'find a * manufacturer', 'who makes', 'cut and sew', 'private label', 'white label', 'tech pack', 'low moq', 'small batch'],
  weak: ['moq', 'minimum order', 'sourcing', 'supplier', 'startup', 'clothing line', 'first collection', 'apparel', 'garment'],
  block: ['for hire', 'we are a * manufacturer', 'we manufacture', 'our factory', 'dm us', 'hiring', 'job', 'salary'],
  minScore: 30,
  lastCheckedAt: ago(12 * MIN),
  lastOkAt: ago(12 * MIN),
  lastStatus: 'ok',
  lastError: '',
});
