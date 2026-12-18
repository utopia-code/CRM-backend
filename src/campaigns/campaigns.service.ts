import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { CampaignClient } from 'src/campaigns/entities/campaign-client.entity';
import { Client } from 'src/client/entities/client.entity';
import { Interaction } from 'src/interactions/entities/interaction.entity';
import { CampaignResult } from 'src/interactions/enums/campaign-result';
import { InteractionCategory } from 'src/interactions/enums/interaction-category.enum';
import { InteractionType } from 'src/interactions/enums/interaction-type.enum';
import { ScheduleEntry } from 'src/schedule/entities/schedule-entry.entity';
import { ScheduleType } from 'src/schedule/enums/schedule-type.enum';
import { Task } from 'src/tasks/entities/task.entity';
import { TaskStatus } from 'src/tasks/enums/task-status.enum';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { CampaignDetailDto } from './dto/campaign-detail-dto';
import { CampaignListDto } from './dto/campaign-list-dto';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { Campaign } from './entities/campaign.entity';

@Injectable()
export class CampaignsService {
  constructor(
    @InjectRepository(Campaign)
    private readonly campaignRepo: Repository<Campaign>,

    @InjectRepository(ScheduleEntry)
    private readonly scheduleEntryRepo: Repository<ScheduleEntry>,

    private readonly dataSource: DataSource,
  ) {}

  private async createCampaignEntity(
    manager: EntityManager,
    campaignData: Omit<CreateCampaignDto, 'startDate' | 'endDate'>,
  ): Promise<Campaign> {
    const campaign = manager.create(Campaign, campaignData);

    return manager.save(campaign);
  }

  private async createScheduleEntry(
    manager: EntityManager,
    campaign: Campaign,
    startDate: Date,
    endDate?: Date | null,
  ): Promise<ScheduleEntry> {
    const schedule = manager.create(ScheduleEntry, {
      type: ScheduleType.CAMPAIGN,
      startDate,
      endDate: endDate ?? null,
      campaign,
    });

    return manager.save(schedule);
  }

  async createCampaign(createCampaignDto: CreateCampaignDto) {
    return this.dataSource.transaction(async (manager) => {
      const { startDate, endDate, ...campaignData } = createCampaignDto;

      const campaign = await this.createCampaignEntity(manager, campaignData);

      if (startDate !== undefined && startDate !== null) {
        await this.createScheduleEntry(manager, campaign, startDate, endDate);
      }

      return manager.findOneOrFail(Campaign, {
        where: {
          id: campaign.id,
        },
        relations: {
          scheduleEntry: true,
        },
      });
    });
  }

  async updateCampaign(
    id: number,
    updateCampaignDto: UpdateCampaignDto,
  ): Promise<Campaign> {
    return this.dataSource.transaction(async (manager) => {
      const { startDate, endDate, ...campaignData } = updateCampaignDto;

      const campaign = await manager.findOneOrFail(Campaign, {
        where: { id },
        relations: {
          scheduleEntry: true,
        },
      });

      manager.merge(Campaign, campaign, campaignData);

      await manager.save(Campaign, campaign);

      if (startDate === null) {
        if (campaign.scheduleEntry) {
          await manager.remove(ScheduleEntry, campaign.scheduleEntry);
        }
      } else if (startDate !== undefined) {
        if (campaign.scheduleEntry) {
          campaign.scheduleEntry.startDate = startDate;

          if (endDate !== undefined) {
            campaign.scheduleEntry.endDate = endDate;
          }

          await manager.save(ScheduleEntry, campaign.scheduleEntry);
        } else {
          await this.createScheduleEntry(manager, campaign, startDate, endDate);
        }
      } else if (endDate !== undefined && campaign.scheduleEntry) {
        campaign.scheduleEntry.endDate = endDate;
        await manager.save(ScheduleEntry, campaign.scheduleEntry);
      }

      return manager.findOneOrFail(Campaign, {
        where: { id },
        relations: {
          scheduleEntry: true,
        },
      });
    });
  }

  async findCampaignList(): Promise<CampaignListDto[]> {
    const campaigns = await this.campaignRepo
      .createQueryBuilder('campaign')
      .leftJoin('campaign.scheduleEntry', 'scheduleEntry')
      .select('campaign.id', 'id')
      .addSelect('campaign.name', 'name')
      .addSelect('campaign.status', 'status')
      .addSelect('scheduleEntry.startDate', 'startDate')
      .addSelect('scheduleEntry.endDate', 'endDate')
      .addSelect(
        (subQuery) =>
          subQuery
            .select('COUNT(*)')
            .from(CampaignClient, 'cc')
            .where('cc.campaign_id = campaign.id'),
        'clientsCount',
      )
      .addSelect(
        (subQuery) =>
          subQuery
            .select('COUNT(*)')
            .from(Interaction, 'interaction')
            .innerJoin('interaction.campaignClient', 'cc')
            .where('cc.campaign_id = campaign.id'),
        'interactionsCount',
      )
      .getRawMany();

    return campaigns.map((campaign) => ({
      id: Number(campaign.id),
      name: campaign.name,
      status: campaign.status,
      startDate: campaign.startDate ?? null,
      endDate: campaign.endDate ?? null,
      summary: {
        clients: Number(campaign.clientsCount),
        interactions: Number(campaign.interactionsCount),
      },
    }));
  }

  async findCampaignDetail(id: number): Promise<CampaignDetailDto> {
    const campaign = await this.campaignRepo.findOneOrFail({
      where: { id },
      relations: {
        scheduleEntry: true,
      },
    });

    const manager = this.campaignRepo.manager;

    // --------------------------------------------------
    // 1. Reach statistics
    // --------------------------------------------------

    const reachRaw = await manager
      .createQueryBuilder()
      .select('COUNT(DISTINCT cc.id)', 'totalClients')
      .addSelect(
        `COUNT(DISTINCT CASE
        WHEN interaction.id IS NOT NULL THEN cc.id
      END)`,
        'contacted',
      )
      .addSelect(
        `COUNT(CASE
        WHEN interaction.type = :call THEN interaction.id
      END)`,
        'phone',
      )
      .addSelect(
        `COUNT(CASE
        WHEN interaction.type = :email THEN interaction.id
      END)`,
        'email',
      )
      .addSelect(
        `COUNT(CASE
        WHEN interaction.type = :meeting THEN interaction.id
      END)`,
        'meeting',
      )
      .from(CampaignClient, 'cc')
      .leftJoin(
        'cc.interactions',
        'interaction',
        'interaction.category = :category',
      )
      .where('cc.campaign_id = :id', { id })
      .setParameters({
        id,
        category: InteractionCategory.CAMPAIGN,
        call: InteractionType.CALL,
        email: InteractionType.EMAIL,
        meeting: InteractionType.MEETING,
      })
      .getRawOne();

    const totalClients = Number(reachRaw.totalClients);
    const contactedClients = Number(reachRaw.contacted);

    const percentage =
      totalClients > 0
        ? Math.round((contactedClients / totalClients) * 100)
        : 0;

    const reach = {
      total: contactedClients,
      phone: Number(reachRaw.phone),
      email: Number(reachRaw.email),
      meeting: Number(reachRaw.meeting),
      percentage,
    };

    // --------------------------------------------------
    // 2. Campaign last interaction per client
    // --------------------------------------------------

    const latestInteractionQuery = manager
      .createQueryBuilder()
      .subQuery()
      .select('latest.id')
      .from(Interaction, 'latest')
      .leftJoin('latest.scheduleEntry', 'latestSchedule')
      .where('latest.campaign_client_id = cc.id')
      .andWhere('latest.category = :category')
      .orderBy('latestSchedule.startDate', 'DESC', 'NULLS LAST')
      .addOrderBy('latest.id', 'DESC')
      .limit(1)
      .getQuery();

    // --------------------------------------------------
    // 3. Campaign results
    // --------------------------------------------------

    const resultsRaw = await manager
      .createQueryBuilder()
      .select(
        `COUNT(*) FILTER (
        WHERE latestInteraction.campaignResult = :positive
      )`,
        'positive',
      )
      .addSelect(
        `COUNT(*) FILTER (
        WHERE latestInteraction.campaignResult = :pending
      )`,
        'pending',
      )
      .addSelect(
        `COUNT(*) FILTER (
        WHERE latestInteraction.campaignResult = :negative
      )`,
        'negative',
      )
      .addSelect(
        `COUNT(*) FILTER (
        WHERE latestInteraction.id IS NULL
        OR latestInteraction.campaignResult = :notContacted
      )`,
        'notContacted',
      )
      .from(CampaignClient, 'cc')
      .leftJoin(
        Interaction,
        'latestInteraction',
        `latestInteraction.id = (${latestInteractionQuery})`,
      )
      .where('cc.campaign_id = :id')
      .setParameters({
        id,
        category: InteractionCategory.CAMPAIGN,
        positive: CampaignResult.POSITIVE,
        pending: CampaignResult.PENDING,
        negative: CampaignResult.NEGATIVE,
        notContacted: CampaignResult.NOT_CONTACTED,
      })
      .getRawOne();

    const results = {
      positive: Number(resultsRaw.positive),
      pending: Number(resultsRaw.pending),
      negative: Number(resultsRaw.negative),
      notContacted: Number(resultsRaw.notContacted),

      positivePercentage:
        contactedClients > 0
          ? Math.round((Number(resultsRaw.positive) / contactedClients) * 100)
          : 0,
    };

    // --------------------------------------------------
    // 4. Campaign clients
    // --------------------------------------------------

    const campaignClients = await manager
      .createQueryBuilder(CampaignClient, 'cc')
      .innerJoinAndSelect('cc.client', 'client')
      .leftJoinAndSelect('client.contacts', 'contact')
      .where('cc.campaign_id = :id', { id })
      .orderBy('client.organization', 'ASC')
      .addOrderBy('cc.id', 'ASC')
      .addOrderBy('contact.id', 'ASC')
      .getMany();

    // --------------------------------------------------
    // 5. Campaign interactions
    // --------------------------------------------------

    const interactions = await manager
      .createQueryBuilder(Interaction, 'interaction')
      .innerJoinAndSelect('interaction.campaignClient', 'cc')
      .leftJoinAndSelect('interaction.scheduleEntry', 'scheduleEntry')
      .where('cc.campaign_id = :id', { id })
      .andWhere('interaction.category = :category', {
        category: InteractionCategory.CAMPAIGN,
      })
      .orderBy('scheduleEntry.startDate', 'DESC')
      .addOrderBy('interaction.id', 'DESC')
      .getMany();

    const interactionsByCampaignClient = new Map<number, Interaction[]>();

    for (const interaction of interactions) {
      const campaignClientId = interaction.campaignClient?.id;

      if (campaignClientId === undefined) {
        continue;
      }

      const current = interactionsByCampaignClient.get(campaignClientId) ?? [];

      current.push(interaction);

      interactionsByCampaignClient.set(campaignClientId, current);
    }

    // --------------------------------------------------
    // 6. Individual clients statistics
    // --------------------------------------------------

    const clientIds = campaignClients.map((cc) => cc.client.id);

    const interactionCounts = clientIds.length
      ? await manager
          .createQueryBuilder(Interaction, 'interaction')
          .innerJoin('interaction.client', 'client')
          .leftJoin('interaction.campaignClient', 'campaignClient')
          .select('client.id', 'clientId')
          .addSelect('COUNT(interaction.id)', 'total')
          .addSelect(
            `COUNT(*) FILTER (
          WHERE interaction.category = :category
          AND campaignClient.campaign_id = :campaignId
        )`,
            'campaign',
          )
          .where('client.id IN (:...clientIds)', { clientIds })
          .setParameters({
            category: InteractionCategory.CAMPAIGN,
            campaignId: id,
          })
          .groupBy('client.id')
          .getRawMany()
      : [];

    const interactionCountsMap = new Map<
      number,
      { total: number; campaign: number }
    >();

    for (const row of interactionCounts) {
      interactionCountsMap.set(Number(row.clientId), {
        total: Number(row.total),
        campaign: Number(row.campaign),
      });
    }

    // --------------------------------------------------
    // 7. Pending Tasks
    // --------------------------------------------------

    const pendingTasks = clientIds.length
      ? await manager
          .createQueryBuilder(Task, 'task')
          .innerJoin('task.client', 'client')
          .select('client.id', 'clientId')
          .addSelect('COUNT(task.id)', 'total')
          .where('client.id IN (:...clientIds)', { clientIds })
          .andWhere('task.status != :doneStatus', {
            doneStatus: TaskStatus.DONE,
          })
          .groupBy('client.id')
          .getRawMany()
      : [];

    const pendingTasksMap = new Map<number, number>();

    for (const row of pendingTasks) {
      pendingTasksMap.set(Number(row.clientId), Number(row.total));
    }

    // --------------------------------------------------
    // 8. Response
    // --------------------------------------------------

    return {
      id: campaign.id,
      name: campaign.name,
      status: campaign.status,
      description: campaign.description,
      startDate: campaign.scheduleEntry?.startDate ?? null,
      endDate: campaign.scheduleEntry?.endDate ?? null,

      summary: {
        reach,
        results,
      },

      clients: campaignClients.map((cc) => {
        const clientId = cc.client.id;

        const clientCounts = interactionCountsMap.get(clientId);

        const clientInteractions =
          interactionsByCampaignClient.get(cc.id) ?? [];

        return {
          id: cc.id,
          clientId,
          organization: cc.client.organization,

          contacts: cc.client.contacts.slice(0, 1).map((contact) => ({
            id: contact.id,
            name: contact.name,
            role: contact.role,
            telephone: contact.telephone,
            email: contact.email,
          })),

          interactions: clientInteractions.map((interaction) => ({
            id: interaction.id,
            type: interaction.type,
            subject: interaction.subject,
            notes: interaction.notes ?? null,
            duration: interaction.duration ?? null,
            startDate: interaction.scheduleEntry?.startDate ?? null,
            campaignResult:
              interaction.campaignResult ?? CampaignResult.NOT_CONTACTED,
          })),

          campaignInteractionsCount: clientCounts?.campaign ?? 0,
          totalInteractionsCount: clientCounts?.total ?? 0,
          pendingTasksCount: pendingTasksMap.get(clientId) ?? 0,
        };
      }),
    };
  }

  async addCampaignClients(
    campaignId: number,
    clientIds: number[],
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const campaign = await manager.getRepository(Campaign).findOne({
        where: { id: campaignId },
      });

      if (!campaign) {
        throw new NotFoundException('Campaign not found');
      }

      const uniqueClientIds = [...new Set(clientIds)];

      const clients = await manager.getRepository(Client).find({
        where: {
          id: In(uniqueClientIds),
        },
      });

      if (clients.length !== uniqueClientIds.length) {
        throw new NotFoundException('One or more clients were not found');
      }

      const repository = manager.getRepository(CampaignClient);

      const existing = await repository.find({
        where: {
          campaign: { id: campaignId },
          client: { id: In(uniqueClientIds) },
        },
        relations: {
          client: true,
        },
      });

      const existingIds = new Set(existing.map((item) => item.client.id));

      const newClients = clients.filter(
        (client) => !existingIds.has(client.id),
      );

      const campaignClients = newClients.map((client) =>
        repository.create({
          campaign,
          client,
        }),
      );

      if (campaignClients.length) {
        await repository.save(campaignClients);
      }
    });
  }

  async removeCampaign(id: number): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const campaign = await manager.findOne(Campaign, {
        where: { id },
        relations: {
          scheduleEntry: true,
          campaignClients: true,
        },
      });

      if (!campaign) {
        throw new NotFoundException('Campaña no encontrada');
      }

      const campaignClientIds = campaign.campaignClients.map(
        (campaignClient) => campaignClient.id,
      );

      // Delete interactions
      if (campaignClientIds.length > 0) {
        await manager
          .createQueryBuilder()
          .delete()
          .from(Interaction)
          .where('campaign_client_id IN (:...ids)', {
            ids: campaignClientIds,
          })
          .execute();
      }

      // Delete startDate of scheduleEntry
      if (campaign.scheduleEntry) {
        await manager.remove(ScheduleEntry, campaign.scheduleEntry);
      }

      // Delete campaign
      await manager.remove(Campaign, campaign);
    });
  }
}
