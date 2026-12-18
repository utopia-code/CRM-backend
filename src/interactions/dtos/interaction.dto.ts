import { InteractionCategory } from '../enums/interaction-category.enum';
import { InteractionType } from '../enums/interaction-type.enum';

export class InteractionDto {
  id: number;
  type: InteractionType;
  category: InteractionCategory;
  subject: string;
  notes: string | null;
  startDate: Date;
  duration: number | null;
}

export class ClientInteractionDto extends InteractionDto {
  campaignId: number | null;
  campaignName: string | null;
}

export class ClientInteractionsResponseDto {
  organization: string;
  interactions: ClientInteractionDto[];
}
