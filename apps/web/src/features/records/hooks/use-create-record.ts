import { useQueryClient } from '@tanstack/react-query';
import { useRecordsControllerCreate } from '@/lib/api';
import type { CreateRecordDto } from '@/lib/api/models/createRecordDto';

export function useCreateRecord() {
  const queryClient = useQueryClient();
  const mutation = useRecordsControllerCreate();

  async function create(data: CreateRecordDto) {
    const record = await mutation.mutateAsync({ data });
    void queryClient.invalidateQueries({ queryKey: ['/records'] });
    return record;
  }

  return { create, isPending: mutation.isPending };
}
