import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { supabase } from './supabase';

// Listens for other members' changes and refetches. Changes made on this phone are skipped
// while they're in flight, so a refetch can't briefly undo a tap that hasn't saved yet.
export function useHouseholdSync(householdId: string) {
  const queryClient = useQueryClient();

  useEffect(() => {
    let isActive = true;
    const channel = supabase.channel(`household:${householdId}`, { config: { private: true } });

    function refresh() {
      if (queryClient.isMutating({ mutationKey: ['stock', householdId] }) > 0) {
        return;
      }
      queryClient.invalidateQueries({ queryKey: ['households', householdId] });
      queryClient.invalidateQueries({ queryKey: ['households', 'mine'] });
    }

    channel.on('broadcast', { event: '*' }, refresh);

    supabase.realtime.setAuth().then(() => {
      if (!isActive) return;
      channel.subscribe((status) => {
        // Also refresh on every (re)connect, to pick up anything missed while disconnected.
        if (status === 'SUBSCRIBED') refresh();
      });
    });

    return () => {
      isActive = false;
      supabase.removeChannel(channel);
    };
  }, [householdId, queryClient]);
}
