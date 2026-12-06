import { CampaignStatus } from '../enums/campaign-status.enum';

export class CampaignListDto {
  id: number;
  name: string;
  status: CampaignStatus;

  startDate: Date | null;
  endDate: Date | null;

  summary: {
    clients: number;
    interactions: number;
  };
}
