'use client';

/**
 * Order rules of the shop (#1698 "Cho chọn ngày quá khứ"): GET /api/settings/orders, any signed-in role. The last answer
 * is kept for the session so the create screen does not wait on it twice; every mount asks again. A failed call leaves
 * `settings` null, which every screen treats as "off" (past days stay closed, as in #1684).
 */
import { useCallback, useEffect, useState } from 'react';
import { settingsApi, type ShopOrderSettings } from '@rentalshop/utils';

let last: ShopOrderSettings | null = null;

export function useOrderSettings(enabled = true) {
  const [settings, setSettings] = useState<ShopOrderSettings | null>(last);
  const [loading, setLoading] = useState(enabled && !last);

  const reload = useCallback(async () => {
    try {
      const res = await settingsApi.getOrderSettings();
      if (res.success && res.data) {
        last = res.data;
        setSettings(res.data);
      }
    } catch {
      // Unknown: the screens behave as "off"
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);

  return {
    settings,
    loading,
    reload,
    setSettings: (next: ShopOrderSettings) => {
      last = next;
      setSettings(next);
    },
  };
}
