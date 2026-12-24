jest.mock('./client', () => ({ apiJson: jest.fn() }));
import { parseRecapDeepLink } from './recap';

describe('parseRecapDeepLink', () => {
  it('type=recap payload에서 range와 offset을 추출한다', () => {
    expect(parseRecapDeepLink({ type: 'recap', range: 'month', offset: 1 })).toEqual({
      range: 'month',
      offset: 1,
    });
    expect(parseRecapDeepLink({ type: 'recap', range: 'day', offset: 0 })).toEqual({
      range: 'day',
      offset: 0,
    });
  });

  it('파라미터가 깨졌거나 누락돼도 안전한 기본값(week, offset=1)으로 흡수한다', () => {
    expect(parseRecapDeepLink({ type: 'recap', range: 'weird', offset: -3 })).toEqual({
      range: 'week',
      offset: 1,
    });
    expect(parseRecapDeepLink({ type: 'recap' })).toEqual({
      range: 'week',
      offset: 1,
    });
  });

  it('리캡 외 payload는 null을 반환한다', () => {
    expect(parseRecapDeepLink(null)).toBeNull();
    expect(parseRecapDeepLink({ type: 'reminder' })).toBeNull();
  });
});
