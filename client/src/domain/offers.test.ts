import vectors from '@shared/offer-vectors.json';
import { expect, test } from 'vitest';
import { applyOffers, type OfferLine, type RunningOffer } from './offers';

test.each(vectors)('offer: $name', (v) => expect(applyOffers(v.lines as OfferLine[], v.offers as unknown as RunningOffer[]).map((o) => [o.off, o.offer_id])).toEqual(v.expect));
