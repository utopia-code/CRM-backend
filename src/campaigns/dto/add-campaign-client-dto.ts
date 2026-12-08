import { ArrayNotEmpty, IsArray, IsInt } from 'class-validator';

export class AddCampaignClientsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsInt({ each: true })
  clientIds: number[];
}
