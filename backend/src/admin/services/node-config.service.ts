import { TOAPIS_NEW_IMAGE_MODELS, TOAPIS_VIP_IMAGE_MODELS, TOAPIS_GPT_IMAGE_STANDARD_MODELS, NANO_BANANA_21_MODEL, NANO_BANANA_21_OFFICIAL_MODEL, NANO_BANANA_21_MODELS, isNanoBanana21Model, NANO_BANANA_21_ASPECT_RATIOS, isToapisVipImageModel, normalizeNano21ModelPricing } from '../../ai/services/toapis-image-models';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import {
  MODEL_PROVIDER_MAPPING_SETTING_KEY,
  DEFAULT_MODEL_PROVIDER_MAPPING_V2,
} from '../../ai/services/model-routing.service';
import {
  resolveManagedModelPricingV2,
  resolveManagedConsumerPolicy,
  resolveManagedVendorDefaultPricing,
  resolveManagedVendorPricingV2,
  type ManagedPricingVendorLike,
} from '../../ai/services/model-pricing-resolver';
import { applyConsumerCreditDiscount } from '../../credits/consumer-credit-operation';
import {
  SEEDANCE20_DISCOUNT_CREDITS,
  SEEDANCE20_DISCOUNT_PRICE_YUAN,
  normalizeSeedance20DiscountPricing,
} from '../../ai/services/seedance20-pricing';

export interface NodeConfigDto {
  nodeKey: string;
  nameZh: string;
  nameEn: string;
  category?: string;
  status?: string;
  statusMessage?: string;
  creditsPerCall?: number;
  priceYuan?: number;
  serviceType?: string;
  sortOrder?: number;
  isVisible?: boolean;
  description?: string;
  metadata?: Record<string, any>;
}

export interface UpdateNodeConfigDto {
  nameZh?: string;
  nameEn?: string;
  category?: string;
  status?: string;
  statusMessage?: string;
  creditsPerCall?: number;
  priceYuan?: number;
  serviceType?: string;
  sortOrder?: number;
  isVisible?: boolean;
  description?: string;
  metadata?: Record<string, any>;
}

interface ManagedModelConfig {
  modelKey: string;
  modelName?: string;
  taskType?: string;
  enabled?: boolean;
  defaultVendor?: string;
  vendors?: Array<Record<string, any>>;
  metadata?: Record<string, any>;
}

interface ModelProviderMappingV2Like {
  models?: ManagedModelConfig[];
}

export interface ManagedPricingPreviewInput {
  modelKey: string;
  vendorKey: string;
  context: Record<string, any>;
  pricing?: ManagedPricingVendorLike['pricing'];
  metadata?: Record<string, any>;
  creditsPerCall?: number;
  priceYuan?: number;
}

interface NodeConfigMetadataLike {
  modelKeys?: unknown;
  supportedModels?: unknown;
  defaultData?: unknown;
  vod?: unknown;
  managedModelKey?: unknown;
  managedRoutes?: unknown;
}

interface ManagedRouteView {
  modelKey: string;
  defaultVendor?: string;
  vendors: Array<{
    vendorKey: string;
    platformKey?: string;
    label?: string;
    provider?: string;
    route?: string;
    modelName?: string;
    modelVersion?: string;
    creditsPerCall?: number;
    priceYuan?: number;
    pricing?: Record<string, any>;
  }>;
}

const buildVodNodeMetadata = (
  base: Record<string, any>,
  vod: Record<string, any>,
  options?: {
    nodeKind?: string;
    upstreamDomain?: string;
  },
): Record<string, any> => ({
  ...base,
  nodeKind: options?.nodeKind || 'vod_video_generation',
  routeStrategy: 'model_management_v2',
  upstreamDomain: options?.upstreamDomain || 'vod.tencentcloudapi.com',
  vod,
});

const buildManagedImageNodeMetadata = (params: {
  modelKeys: string[];
  managedModelKey: string;
  defaultData?: Record<string, any>;
  nodeKind?: string;
}): Record<string, any> => ({
  modelKeys: params.modelKeys,
  managedModelKey: params.managedModelKey,
  routeStrategy: 'model_management_v2',
  nodeKind: params.nodeKind || 'ai_image_generation',
  defaultData: {
    managedModelKey: params.managedModelKey,
    ...(params.defaultData || {}),
  },
});

const GPT_IMAGE_25_MODELS = [...TOAPIS_GPT_IMAGE_STANDARD_MODELS, ...TOAPIS_VIP_IMAGE_MODELS];
const NANO2_MODELS = ['gemini-3.1-flash-image-preview', ...NANO_BANANA_21_MODELS];
const nanoManagedKey = (model: string) => isNanoBanana21Model(model) ? model : 'gemini-3.1-image';
const buildNano2Metadata = () => ({
  type: 'nano2', provider: 'nano2', model: NANO_BANANA_21_MODEL, showModelSelector: false,
  modelsByRoute: { normal: NANO_BANANA_21_MODEL, stable: NANO_BANANA_21_OFFICIAL_MODEL },
  supportedModels: [...NANO2_MODELS], resolutions: ['1K', '2K', '4K'],
  aspectRatios: [...NANO_BANANA_21_ASPECT_RATIOS], maxReferenceImages: 14,
  showGoogleSearch: false, showGoogleImageSearch: false,
  compatibilityByModel: {
    'gemini-3.1-flash-image-preview': { managedModelKey: 'gemini-3.1-image', resolutions: ['0.5K', '1K', '2K', '4K'], showGoogleSearch: true, showGoogleImageSearch: true },
  },
  // Visibility follows the two 2.1 routes only. supportedModels/routes retain old-node compatibility.
  ...buildManagedImageNodeMetadata({ modelKeys: [...NANO_BANANA_21_MODELS], managedModelKey: NANO_BANANA_21_MODEL, defaultData: { model: NANO_BANANA_21_MODEL, modelProvider: 'nano2', resolution: '1K', aspectRatio: '1:1', creditsPerCall: 20 } }),
});

// 统一音频工作台的 6 个注册表模型（spec/计费在 model_provider_mapping_v2 注册表）。
const AUDIO_STUDIO_MODEL_KEYS = [
  'doubao-seed-audio-1-0',
  'minimax-speech-2.6-hd',
  'minimax-speech-2.5',
  'minimax-music-2.5+',
  'minimax-music-2.5',
  'tencent-dub',
];
const AUDIO_STUDIO_DEFAULT_MODEL_KEY = 'doubao-seed-audio-1-0';

const buildAudioStudioNodeMetadata = (): Record<string, any> => ({
  type: 'audioStudio',
  routeStrategy: 'model_management_v2',
  nodeKind: 'ai_audio_generation',
  modelKeys: [...AUDIO_STUDIO_MODEL_KEYS],
  managedModelKey: AUDIO_STUDIO_DEFAULT_MODEL_KEY,
  defaultData: {
    managedModelKey: AUDIO_STUDIO_DEFAULT_MODEL_KEY,
    mode: 'seed-audio',
  },
});

const SEEDANCE20_SUPPORTED_MODELS = [
  'seedance-2.0',
  'seedance-2.5',
  'seedance-2.0-fast',
];
const SEED20_SUPPORTED_MODELS = ['seed-2.0-pro', 'seed-2.0-lite', 'seed-2.0-mini'];
const SEEDANCE20_ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'];
const SEEDANCE20_DURATIONS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const SEEDANCE20_RESOLUTIONS = ['480P', '720P', '1080P', '4K'];
const SEED20_RESOLUTIONS = ['480P', '720P', '1080P'];
const SEEDANCE20_DEFAULT_CREDITS = SEEDANCE20_DISCOUNT_CREDITS;
const SEEDANCE20_DEFAULT_PRICE_YUAN = SEEDANCE20_DISCOUNT_PRICE_YUAN;
const SEEDANCE20_INPUT_MODES = [
  'text',
  'first_frame',
  'start_end',
  'reference_images',
  'smart_frames',
  'reference_video',
  'video_editing',
  'video_extend',
  'video_reference',
  'image_audio',
  'image_video',
  'video_audio',
  'image_video_audio',
];
const SEEDANCE20_NOTES = [
  '当前接入模型 ID: doubao-seedance-2-0-260128 / doubao-seedance-2-5-260628',
  'Seedance 2.5：输出时长 4–30 秒，支持 480P / 720P / 1080P / 4K，按 Seedance 2.0 同规格当前每秒单价的 1.5 倍计费',
  'Seedance 2.5 全模态参考按 UI 模式显式发送 omni_reference_task_type=reference/edit/extend；编辑固定 adaptive/-1，延长固定 adaptive；提示词语义仍须与任务类型一致',
  'Seedance 2.5 的多模态参考最多支持 30 张图片、10 路视频、10 路音频（视频/音频单条及总时长均不超过 30 秒）；2.0 系列保持 9/3/3 限制',
  '在线推理限流：企业用户 600 RPM，个人用户 80 RPM；最大并发：企业用户 10',
];
const SEED20_NOTES = [
  '当前接入模型 ID: doubao-seed-2-0-pro-260215 / doubao-seed-2-0-lite-260428 / doubao-seed-2-0-mini-260428',
  '按 Seed 2.0 系列模型切换：Pro/Lite/Mini，运行时自动沿用 Seedance 2.0 模式推导',
  '在线推理限流：企业用户 600 RPM，个人用户 80 RPM；最大并发：企业用户 10',
];

@Injectable()
export class NodeConfigService {
  private readonly logger = new Logger(NodeConfigService.name);

  constructor(private readonly prisma: PrismaService) {}

  private normalizeManagedTaskType(value?: string): 'text' | 'image' | 'video' | 'audio' {
    const normalized = String(value || '')
      .trim()
      .toLowerCase();
    if (normalized === 'text' || normalized === 'input') return 'text';
    if (normalized === 'image') return 'image';
    if (normalized === 'audio') return 'audio';
    return 'video';
  }

  private normalizeManagedNodeCategory(
    value: string | undefined,
    taskType: 'text' | 'image' | 'video' | 'audio',
  ): 'input' | 'image' | 'video' | 'audio' | 'other' {
    const normalized = String(value || '')
      .trim()
      .toLowerCase();
    if (
      normalized === 'input' ||
      normalized === 'image' ||
      normalized === 'video' ||
      normalized === 'audio' ||
      normalized === 'other'
    ) {
      return normalized;
    }
    if (taskType === 'text') return 'input';
    if (taskType === 'image') return 'image';
    if (taskType === 'audio') return 'audio';
    return 'video';
  }

  private async getEnabledManagedModelKeySet(): Promise<Set<string>> {
    const managedModelMap = await this.getManagedModelConfigMap();
    return new Set(Array.from(managedModelMap.keys()));
  }

  private async getManagedModelConfigMap(): Promise<Map<string, ManagedModelConfig>> {
    try {
      const setting = await this.prisma.systemSetting.findUnique({
        where: { key: MODEL_PROVIDER_MAPPING_SETTING_KEY },
      });
      const raw = setting?.value?.trim();
      if (!raw) {
        return new Map();
      }

      const parsed = normalizeSeedance20DiscountPricing(
        JSON.parse(raw) as ModelProviderMappingV2Like,
      );
      const savedModels = Array.isArray(parsed?.models) ? parsed.models.filter(Boolean).map(normalizeNano21ModelPricing) : [];

      // 这里直读 SystemSetting，须同步模型路由的新增型号兼容逻辑。
      // 只补缺失型号，保留管理员显式禁用的记录。
      const presentKeys = new Set(
        savedModels
          .map((m) => String((m as any)?.modelKey || '').trim())
          .filter(Boolean),
      );
      const missingDefaults = ((DEFAULT_MODEL_PROVIDER_MAPPING_V2.models || []) as any[]).filter(
        (m) => m && (m.taskType === 'audio' ||
          [...TOAPIS_GPT_IMAGE_STANDARD_MODELS, 'gpt-image-2.5', 'gemini-3.1-image', ...TOAPIS_NEW_IMAGE_MODELS].includes(m.modelKey)) &&
          !presentKeys.has(String(m.modelKey).trim()),
      );
      const models = [...savedModels, ...(missingDefaults as typeof savedModels)];

      return new Map(
        models
          .filter(
            (model) =>
              model &&
              model.enabled !== false &&
              (!TOAPIS_NEW_IMAGE_MODELS.includes(model.modelKey) || model.vendors?.some(vendor => vendor.enabled !== false)) &&
              typeof model.modelKey === 'string' &&
              model.modelKey.trim(),
          )
          .map((model) => [String(model.modelKey).trim(), model] as const),
      );
    } catch (error) {
      this.logger.warn(
        `读取模型管理配置失败，节点可见性回退为不过滤: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return new Map();
    }
  }

  async previewManagedPricing(input: ManagedPricingPreviewInput) {
    const modelKey = String(input?.modelKey || '').trim();
    const vendorKey = String(input?.vendorKey || '').trim();
    if (!modelKey || !vendorKey) {
      throw new NotFoundException('模型或供应商不能为空');
    }

    const pricingContext =
      input.context && typeof input.context === 'object' && !Array.isArray(input.context)
        ? {
            ...input.context,
            modelKey,
            vendorKey,
          }
        : { modelKey, vendorKey };

    let resolved;
    const hasDraftPricing =
      (input.pricing && typeof input.pricing === 'object' && !Array.isArray(input.pricing)) ||
      (input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata)) ||
      typeof input.creditsPerCall === 'number' ||
      typeof input.priceYuan === 'number';

    if (hasDraftPricing) {
      resolved = await resolveManagedVendorPricingV2(
        {
          vendorKey,
          pricing: input.pricing,
          metadata: input.metadata,
          creditsPerCall: input.creditsPerCall,
          priceYuan: input.priceYuan,
        },
        pricingContext,
      );
    } else {
      const setting = await this.prisma.systemSetting.findUnique({
        where: { key: MODEL_PROVIDER_MAPPING_SETTING_KEY },
        select: { value: true },
      });
      const raw = typeof setting?.value === 'string' ? setting.value.trim() : '';
      if (!raw) {
        throw new NotFoundException('模型管理配置不存在');
      }

      const parsed = JSON.parse(raw) as ModelProviderMappingV2Like;
      resolved = await resolveManagedModelPricingV2(
        parsed,
        modelKey,
        vendorKey,
        pricingContext,
      );
    }

    const consumerPolicy =
      resolved.consumerPolicy ||
      resolveManagedConsumerPolicy(input.pricing, pricingContext);
    const consumerCharge = applyConsumerCreditDiscount({
      listCredits: Number(resolved.price?.credits) || 0,
      ...(Number.isFinite(Number(resolved.price?.priceYuan))
        ? { catalogPriceYuan: Number(resolved.price.priceYuan) }
        : {}),
      consumerPolicy,
    });

    return {
      modelKey,
      vendorKey,
      pricingContext,
      matchedRuleKey: resolved.ruleKey,
      label: resolved.label,
      evaluatorKey: resolved.evaluatorKey,
      evaluatorType: resolved.evaluatorType,
      pricingVersion: resolved.pricingVersion,
      price: resolved.price,
      consumerPolicy,
      consumerCharge,
      effectiveCredits: consumerCharge?.chargedCredits ?? resolved.price?.credits,
      available: consumerPolicy?.availability?.available !== false,
      unavailableMessage: consumerPolicy?.availability?.message,
      calcTrace: resolved.calcTrace,
      source: resolved.source,
    };
  }

  private buildManagedRouteView(model: ManagedModelConfig): ManagedRouteView | null {
    const modelKey = typeof model?.modelKey === 'string' ? model.modelKey.trim() : '';
    if (!modelKey) return null;

    const vendors = Array.isArray(model.vendors)
      ? model.vendors
          .filter(
            (vendor) =>
              vendor &&
              vendor.enabled !== false &&
              typeof vendor.vendorKey === 'string' &&
              vendor.vendorKey.trim(),
          )
          .map((vendor) => {
            const resolvedPricing = resolveManagedVendorDefaultPricing(
              vendor as Record<string, any>,
            );
            const credits =
              typeof resolvedPricing.price.credits === 'number'
                ? resolvedPricing.price.credits
                : Number(vendor.creditsPerCall);
            const priceYuan =
              typeof resolvedPricing.price.priceYuan === 'number'
                ? resolvedPricing.price.priceYuan
                : Number(vendor.priceYuan);
            return {
              vendorKey: String(vendor.vendorKey).trim(),
              platformKey:
                typeof vendor.platformKey === 'string' && vendor.platformKey.trim()
                  ? vendor.platformKey.trim()
                  : undefined,
              label:
                typeof vendor.label === 'string' && vendor.label.trim()
                  ? vendor.label.trim()
                  : undefined,
              provider:
                typeof vendor.provider === 'string' && vendor.provider.trim()
                  ? vendor.provider.trim()
                  : undefined,
              route:
                typeof vendor.route === 'string' && vendor.route.trim()
                  ? vendor.route.trim()
                  : undefined,
              modelName:
                typeof vendor.modelName === 'string' && vendor.modelName.trim()
                  ? vendor.modelName.trim()
                  : undefined,
              modelVersion:
                typeof vendor.modelVersion === 'string' && vendor.modelVersion.trim()
                  ? vendor.modelVersion.trim()
                  : undefined,
              creditsPerCall:
                Number.isFinite(credits) && credits >= 0 ? credits : undefined,
              priceYuan:
                Number.isFinite(priceYuan) && priceYuan >= 0 ? priceYuan : undefined,
              pricing:
                vendor.pricing && typeof vendor.pricing === 'object'
                  ? (vendor.pricing as Record<string, any>)
                  : undefined,
            };
          })
      : [];

    return {
      modelKey,
      defaultVendor:
        typeof model.defaultVendor === 'string' && model.defaultVendor.trim()
          ? model.defaultVendor.trim()
          : undefined,
      vendors,
    };
  }

  private hasAvailableManagedModel(
    metadata: NodeConfigMetadataLike | null | undefined,
    enabledModelKeys: Set<string>,
  ): boolean {
    if (!metadata || typeof metadata !== 'object') {
      return true;
    }

    const modelKeys = Array.isArray(metadata.modelKeys)
      ? metadata.modelKeys.map((item) => String(item).trim()).filter(Boolean)
      : [];

    if (!modelKeys.length) {
      return true;
    }

    if (enabledModelKeys.size === 0) {
      return false;
    }

    return modelKeys.some((key) => enabledModelKeys.has(key));
  }

  private normalizeManagedNodeMetadata(
    nodeKey: string,
    metadata: NodeConfigMetadataLike | null | undefined,
    enabledModelKeys: Set<string>,
    managedModelMap: Map<string, ManagedModelConfig>,
  ): Record<string, any> | undefined {
    if (!metadata || typeof metadata !== 'object') {
      return metadata as Record<string, any> | undefined;
    }

    const nextMetadata = { ...(metadata as Record<string, any>) };
    const currentModelKeys = Array.isArray(metadata.modelKeys)
      ? metadata.modelKeys.map((item) => String(item).trim()).filter(Boolean)
      : [];

    if (currentModelKeys.length > 0) {
      nextMetadata.modelKeys = currentModelKeys.filter((key) => enabledModelKeys.has(key));
    }

    if (nodeKey === 'gptImage25') {
      const supportedModels = currentModelKeys.filter((key) => enabledModelKeys.has(key));
      nextMetadata.supportedModels = supportedModels;
      const selectedModel = supportedModels[0];
      nextMetadata.managedRoutesByModel = Object.fromEntries(supportedModels.map((key) => {
        const model = managedModelMap.get(key);
        return [key, model ? this.buildManagedRouteView(model) : null];
      }));
      if (selectedModel) {
        nextMetadata.model = selectedModel;
        nextMetadata.defaultData = { ...nextMetadata.defaultData, model: selectedModel, quality: isToapisVipImageModel(selectedModel) ? 'high' : undefined };
      }
    }

    if (nodeKey === 'nano2') {
      const supportedModels = NANO2_MODELS.filter(key => enabledModelKeys.has(nanoManagedKey(key)));
      nextMetadata.supportedModels = supportedModels;
      nextMetadata.managedRoutesByModel = Object.fromEntries(supportedModels.map(key => {
        const model = managedModelMap.get(nanoManagedKey(key));
        return [key, model ? this.buildManagedRouteView(model) : null];
      }));
      nextMetadata.model = NANO_BANANA_21_MODEL;
      nextMetadata.defaultData = { ...nextMetadata.defaultData, model: NANO_BANANA_21_MODEL, managedModelKey: NANO_BANANA_21_MODEL };
    }

    const explicitManagedModelKey =
      typeof metadata.managedModelKey === 'string' ? metadata.managedModelKey.trim() : '';
    const targetManagedModelKey =
      (nodeKey === 'gptImage25' || nodeKey === 'nano2') && nextMetadata.supportedModels?.length
        ? nodeKey === 'nano2' ? nanoManagedKey(nextMetadata.model) : nextMetadata.model
        : explicitManagedModelKey && managedModelMap.has(explicitManagedModelKey)
        ? explicitManagedModelKey
        : currentModelKeys.find((key) => managedModelMap.has(key)) || '';

    if (targetManagedModelKey) {
      const managedModel = managedModelMap.get(targetManagedModelKey);
      const managedRoutes = managedModel ? this.buildManagedRouteView(managedModel) : null;
      if (managedRoutes) {
        nextMetadata.managedModelKey = targetManagedModelKey;
        nextMetadata.managedRoutes = managedRoutes;

        // 当前画布中已配置 Tencent VOD 的视频模型必须走 VOD 单一路由。
        // Seedance/Wan 等没有 Tencent vendor 的模型保持原默认路由。
        const tencentVideoVendor =
          managedModel?.taskType === 'video'
            ? managedRoutes.vendors.find(
                (vendor) =>
                  vendor.vendorKey === 'tencent_vod' || vendor.vendorKey === 'tengxun',
              )
            : undefined;
        const selectedVendor =
          tencentVideoVendor ||
          managedRoutes.vendors.find((vendor) => vendor.vendorKey === managedRoutes.defaultVendor) ||
          managedRoutes.vendors[0];

        if (selectedVendor) {
          if (
            nextMetadata.defaultData &&
            typeof nextMetadata.defaultData === 'object'
          ) {
            nextMetadata.defaultData = {
              ...(nextMetadata.defaultData as Record<string, any>),
              managedModelKey: targetManagedModelKey,
              vendorKey: selectedVendor.vendorKey,
              platformKey: selectedVendor.platformKey || selectedVendor.vendorKey,
              ...(managedModel?.taskType === 'video'
                ? {
                    channelTier: tencentVideoVendor ? 'vip' : 'default',
                    channelSelectionExplicit: Boolean(tencentVideoVendor),
                  }
                : {}),
              creditsPerCall:
                typeof selectedVendor.creditsPerCall === 'number'
                  ? selectedVendor.creditsPerCall
                  : (nextMetadata.defaultData as Record<string, any>).creditsPerCall,
              pricing:
                selectedVendor.pricing && typeof selectedVendor.pricing === 'object'
                  ? selectedVendor.pricing
                  : (nextMetadata.defaultData as Record<string, any>).pricing,
            };
          }

          if (nextMetadata.vod && typeof nextMetadata.vod === 'object') {
            nextMetadata.vod = {
              ...(nextMetadata.vod as Record<string, any>),
              label:
                selectedVendor.label ||
                (nextMetadata.vod as Record<string, any>).label,
              modelName:
                selectedVendor.modelName ||
                (nextMetadata.vod as Record<string, any>).modelName,
              modelVersion:
                selectedVendor.modelVersion ||
                (nextMetadata.vod as Record<string, any>).modelVersion,
            };
          }
        }
      }
    }

    // 音频工作台：把节点声明的全部音频模型聚合成 managedRoutes.vendors（每个模型一项），
    // 并把各模型 metadata.audioSpec 原样透出给前端（buildManagedRouteView 不透传 metadata，
    // 故这里专门挂上 audioSpec，前端据此渲染 spec 表单）。
    if (nodeKey === 'audioStudio' && currentModelKeys.length > 0) {
      const audioVendors = currentModelKeys
        .map((key) => {
          const model = managedModelMap.get(key);
          if (!model) return null;
          const view = this.buildManagedRouteView(model);
          const defaultVendor =
            view?.vendors.find((vendor) => vendor.vendorKey === view.defaultVendor) ||
            view?.vendors[0];
          const audioSpec =
            model.metadata && typeof model.metadata === 'object'
              ? (model.metadata as Record<string, any>).audioSpec
              : undefined;
          return {
            vendorKey: model.modelKey,
            platformKey: defaultVendor?.platformKey,
            label: model.modelName || model.modelKey,
            provider: defaultVendor?.provider,
            route: defaultVendor?.route,
            creditsPerCall: defaultVendor?.creditsPerCall,
            priceYuan: defaultVendor?.priceYuan,
            pricing: defaultVendor?.pricing,
            audioSpec:
              audioSpec && typeof audioSpec === 'object' ? audioSpec : undefined,
          };
        })
        .filter(Boolean) as Array<Record<string, any>>;

      if (audioVendors.length > 0) {
        const defaultKey =
          explicitManagedModelKey && audioVendors.some((v) => v.vendorKey === explicitManagedModelKey)
            ? explicitManagedModelKey
            : audioVendors[0].vendorKey;
        nextMetadata.managedModelKey = defaultKey;
        nextMetadata.managedRoutes = {
          modelKey: 'audioStudio',
          defaultVendor: defaultKey,
          vendors: audioVendors,
        };
        if (nextMetadata.defaultData && typeof nextMetadata.defaultData === 'object') {
          nextMetadata.defaultData = {
            ...(nextMetadata.defaultData as Record<string, any>),
            managedModelKey: defaultKey,
          };
        }
      }
    }

    if (nodeKey === 'viduVideo') {
      const supportsQ2 = enabledModelKeys.has('vidu-q2');
      const supportsQ3Family = enabledModelKeys.has('vidu-q3');
      const supportedModels = [
        ...(supportsQ2 ? ['q2'] : []),
        ...(supportsQ3Family ? ['q3'] : []),
      ];

      nextMetadata.supportedModels = supportedModels;

      const defaultViduModel =
        supportedModels.find(Boolean) || (Array.isArray(metadata.supportedModels)
          ? metadata.supportedModels.map((item) => String(item).trim()).find(Boolean)
          : undefined);

      if (
        nextMetadata.defaultData &&
        typeof nextMetadata.defaultData === 'object' &&
        defaultViduModel
      ) {
        nextMetadata.defaultData = {
          ...(nextMetadata.defaultData as Record<string, any>),
          viduModel: defaultViduModel,
          provider:
            defaultViduModel === 'q2'
              ? 'vidu'
              : 'viduq3-pro',
        };
      }
    }

    return nextMetadata;
  }

  private normalizeNodeConfigOutput<T extends { nodeKey: string; nameZh?: string; nameEn?: string; description?: string | null; metadata?: any }>(
    config: T,
  ): T {
    if (config.nodeKey === 'analysis') {
      return {
        ...config,
        nameZh: 'Image Chat',
        nameEn: 'Image Chat',
        description: '图像对话与提示词提取',
      };
    }

    if (config.nodeKey === 'videoAnalyze') {
      return {
        ...config,
        description: '视频分析动态计费（Seed 2.1 Pro/Lite/Turbo；兼容旧版 2.0，按真实时长）',
      };
    }

    if (
      config.nodeKey !== 'doubaoVideo' &&
      config.nodeKey !== 'seedance20Video' &&
      config.nodeKey !== 'seedVideo' &&
      config.nodeKey !== 'wan27Video'
    ) {
      return config;
    }

    if (config.nodeKey === 'wan27Video') {
      const metadata = {
        ...(config.metadata && typeof config.metadata === 'object' ? config.metadata : {}),
        ...buildVodNodeMetadata(
          {
            type: 'wan27Video',
            provider: 'new-api',
            supportedModels: ['wan2.7-i2v'],
            defaultData: {
              vendorKey: 'new_api',
              platformKey: 'new_api',
              resolution: '1080P',
              duration: 5,
              promptExtend: true,
              watermark: false,
            },
          },
          {
            label: 'New API · DashScope Wan 2.7 I2V',
            modelName: 'Wan',
            modelVersion: '2.7-i2v',
            outputConfig: {
              durations: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
              resolutions: ['720P', '1080P'],
            },
            inputModes: ['text', 'first_frame', 'last_frame', 'first_clip', 'driving_audio'],
            notes: [
              '支持首帧/尾帧/首片段/驱动音频组合输入',
              '由 new-api 阿里渠道统一鉴权，Tanva 后端不持有 DashScope Key',
            ],
          },
          {
            nodeKind: 'new_api_video_generation',
            upstreamDomain: 'dashscope.aliyuncs.com',
          },
        ),
      };

      return {
        ...config,
        description: '阿里百炼 Wan2.7 I2V 视频生成，经 new-api 异步任务接口路由',
        metadata,
      };
    }

    if (config.nodeKey === 'seedVideo') {
      const existingMetadata =
        config.metadata && typeof config.metadata === 'object' ? config.metadata : {};
      const metadata = {
        ...existingMetadata,
        vipOnly:
          typeof (existingMetadata as Record<string, any>)?.vipOnly === 'boolean'
            ? (existingMetadata as Record<string, any>).vipOnly
            : true,
        ...buildVodNodeMetadata(
          {
            type: 'seedVideo',
            provider: 'doubao',
            modelKeys: ['seedance-2.0'],
            supportedModels: SEED20_SUPPORTED_MODELS,
            billingType: 'by_model',
            modelPricing: {
              'seed-2.0-pro': { credits: 600, priceYuan: 6 },
              'seed-2.0-lite': { credits: 150, priceYuan: 1.5 },
              'seed-2.0-mini': { credits: 100, priceYuan: 1 },
            },
            defaultData: {
              provider: 'doubao',
              seedFamily: 'seed2',
              seedanceModel: 'seed-2.0-lite',
              clipDuration: 5,
              resolution: '720P',
              seedanceMode: 'reference_images',
              generateAudio: true,
              camerafixed: false,
              watermark: false,
            },
          },
          {
            label: 'Ark Seed 2.0',
            modelName: 'Seed',
            modelVersion: '2.0',
            outputConfig: {
              aspectRatios: SEEDANCE20_ASPECT_RATIOS,
              durations: SEEDANCE20_DURATIONS,
              resolutions: SEED20_RESOLUTIONS,
              audioGeneration: true,
            },
            inputModes: SEEDANCE20_INPUT_MODES,
            notes: SEED20_NOTES,
          },
          {
            nodeKind: 'ark_video_generation',
            upstreamDomain: 'ark.cn-beijing.volces.com',
          },
        ),
      };

      return {
        ...config,
        description: 'Seed 2.0 系列视频生成，走火山方舟模型管理',
        metadata,
      };
    }

    const isSeedance20 = config.nodeKey === 'seedance20Video';
    const modelVersion = isSeedance20 ? '2.0' : '1.5-pro';
    const supportedModels = isSeedance20 ? SEEDANCE20_SUPPORTED_MODELS : ['seedance-1.5-pro'];
    const resolutions = isSeedance20 ? SEEDANCE20_RESOLUTIONS : ['720P'];
    const notes = isSeedance20
      ? SEEDANCE20_NOTES
      : ['1.5-Pro 当前接入默认分辨率限制为 720P'];

    const metadata = {
      ...(config.metadata && typeof config.metadata === 'object' ? config.metadata : {}),
      ...(isSeedance20
        ? { catalogEndpoint: '/api/ai/video-providers/models?container=seedance' }
        : {}),
      ...buildVodNodeMetadata(
        {
          type: 'doubaoVideo',
          provider: 'doubao',
          modelKeys: [isSeedance20 ? 'seedance-2.0' : 'seedance-1.5'],
          supportedModels,
          defaultData: {
            provider: 'doubao',
            seedanceModel: isSeedance20 ? 'seedance-2.0' : 'seedance-1.5-pro',
            clipDuration: 5,
            resolution: '720P',
            seedanceMode: isSeedance20 ? 'text' : undefined,
            generateAudio: isSeedance20 ? true : undefined,
            camerafixed: false,
            watermark: false,
          },
        },
        {
          label: isSeedance20 ? 'Ark Seedance 2.0' : 'Ark Seedance 1.5-Pro',
          modelName: 'Seedance',
          modelVersion,
          outputConfig: {
            aspectRatios: isSeedance20 ? SEEDANCE20_ASPECT_RATIOS : ['16:9', '9:16', '1:1'],
            durations: isSeedance20 ? SEEDANCE20_DURATIONS : [3, 4, 5, 6, 7, 8, 9, 10],
            resolutions,
            audioGeneration: isSeedance20,
          },
          inputModes: isSeedance20 ? SEEDANCE20_INPUT_MODES : ['text', 'image'],
          notes,
        },
        {
          nodeKind: 'ark_video_generation',
          upstreamDomain: 'ark.cn-beijing.volces.com',
        },
      ),
    };

    return {
      ...config,
      description:
        isSeedance20
          ? 'Seedance 2.0视频生成，走火山方舟模型管理'
          : 'Seedance 1.5 Pro视频，走火山方舟模型管理',
      metadata,
    };
  }

  /**
   * 获取所有节点配置（公开接口，前端使用）
   */
  async getAllNodeConfigs() {
    const configs = await this.prisma.nodeConfig.findMany({
      where: { isVisible: true },
      orderBy: [{ sortOrder: 'asc' }], // 先按 sortOrder 粗排，后面再自定义分类顺序
    });
    const managedModelMap = await this.getManagedModelConfigMap();
    const enabledManagedModelKeys = new Set(Array.from(managedModelMap.keys()));

    // 自定义分类顺序：输入(input) → 图像(image) → 视频(video) → 其他(other)
    const categoryOrder: Record<string, number> = {
      input: 0,
      image: 1,
      video: 2,
      audio: 3,
      other: 4,
    };

    const sorted = configs.sort((a, b) => {
      const ca = categoryOrder[a.category ?? 'other'] ?? 99;
      const cb = categoryOrder[b.category ?? 'other'] ?? 99;
      if (ca !== cb) return ca - cb;
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    });

    const dbConfigs = sorted
      .flatMap((config) => {
        const normalizedConfig = this.normalizeNodeConfigOutput({
          nodeKey: config.nodeKey,
          nameZh: config.nameZh,
          nameEn: config.nameEn,
          category: config.category,
          status: config.status,
          statusMessage: config.statusMessage,
          creditsPerCall: config.creditsPerCall,
          priceYuan: config.priceYuan ? Number(config.priceYuan) : null,
          serviceType: config.serviceType,
          sortOrder: config.sortOrder,
          description: config.description,
          metadata: config.metadata,
        });

        // Upgrade saved singleton/legacy 2.5 catalogs before availability checks.
        // Administrative enabled=false still wins through enabledManagedModelKeys.
        if (normalizedConfig.nodeKey === 'gptImage25') {
          normalizedConfig.metadata = {
            ...(normalizedConfig.metadata as Record<string, unknown> | undefined),
            modelKeys: [...GPT_IMAGE_25_MODELS],
          };
        }

        if (normalizedConfig.nodeKey === 'nano2') {
          normalizedConfig.nameZh = 'Nano Banana 2.1';
          normalizedConfig.nameEn = 'Nano Banana 2.1';
          normalizedConfig.description = 'Nano Banana 2.1，支持文生图及最多 14 张参考图';
          normalizedConfig.metadata = { ...(normalizedConfig.metadata as any), ...buildNano2Metadata() };
        }

        // 必须在 normalizeManagedNodeMetadata 清理禁用 modelKeys 之前判定可见性。
        // 否则一个仅绑定已禁用模型的节点会被清成 modelKeys=[]，继而被误判为
        // “非模型节点”而继续返回给前端。
        if (
          !this.hasAvailableManagedModel(
            normalizedConfig.metadata as NodeConfigMetadataLike | undefined,
            enabledManagedModelKeys,
          )
        ) {
          return [];
        }

        const normalizedMetadata = this.normalizeManagedNodeMetadata(
          normalizedConfig.nodeKey,
          normalizedConfig.metadata as NodeConfigMetadataLike | undefined,
          enabledManagedModelKeys,
          managedModelMap,
        );
        const managedRoutes = normalizedMetadata?.managedRoutes as ManagedRouteView | undefined;
        const selectedVendor =
          managedRoutes?.vendors?.find((vendor) => vendor.vendorKey === managedRoutes.defaultVendor) ||
          managedRoutes?.vendors?.[0];

        return [{
          ...normalizedConfig,
          creditsPerCall:
            typeof selectedVendor?.creditsPerCall === 'number'
              ? selectedVendor.creditsPerCall
              : normalizedConfig.creditsPerCall,
          priceYuan:
            typeof selectedVendor?.priceYuan === 'number'
              ? selectedVendor.priceYuan
              : normalizedConfig.priceYuan,
          metadata: normalizedMetadata,
        }];
      });

    return dbConfigs;
  }

  /**
   * 获取所有节点配置（管理接口，包含隐藏的）
   */
  async getAllNodeConfigsAdmin() {
    const configs = await this.prisma.nodeConfig.findMany({
      orderBy: [{ sortOrder: 'asc' }],
    });

    // 管理端同样按：输入 → 图像 → 视频 → 其他 排序
    const categoryOrder: Record<string, number> = {
      input: 0,
      image: 1,
      video: 2,
      audio: 3,
      other: 4,
    };

    const sorted = configs.sort((a, b) => {
      const ca = categoryOrder[a.category ?? 'other'] ?? 99;
      const cb = categoryOrder[b.category ?? 'other'] ?? 99;
      if (ca !== cb) return ca - cb;
      return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
    });

    return sorted.map((config) => this.normalizeNodeConfigOutput({
      id: config.id,
      nodeKey: config.nodeKey,
      nameZh: config.nameZh,
      nameEn: config.nameEn,
      category: config.category,
      status: config.status,
      statusMessage: config.statusMessage,
      creditsPerCall: config.creditsPerCall,
      priceYuan: config.priceYuan ? Number(config.priceYuan) : null,
      serviceType: config.serviceType,
      sortOrder: config.sortOrder,
      isVisible: config.isVisible,
      description: config.description,
      metadata: config.metadata,
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    }));
  }

  /**
   * 获取单个节点配置
   */
  async getNodeConfig(nodeKey: string) {
    const config = await this.prisma.nodeConfig.findUnique({
      where: { nodeKey },
    });

    if (!config) {
      return null;
    }

    return this.normalizeNodeConfigOutput({
      id: config.id,
      nodeKey: config.nodeKey,
      nameZh: config.nameZh,
      nameEn: config.nameEn,
      category: config.category,
      status: config.status,
      statusMessage: config.statusMessage,
      creditsPerCall: config.creditsPerCall,
      priceYuan: config.priceYuan ? Number(config.priceYuan) : null,
      serviceType: config.serviceType,
      sortOrder: config.sortOrder,
      isVisible: config.isVisible,
      description: config.description,
      metadata: config.metadata,
    });
  }

  /**
   * 创建节点配置
   */
  async createNodeConfig(dto: NodeConfigDto) {
    const config = await this.prisma.nodeConfig.create({
      data: {
        nodeKey: dto.nodeKey,
        nameZh: dto.nameZh,
        nameEn: dto.nameEn,
        category: dto.category || 'other',
        status: dto.status || 'normal',
        statusMessage: dto.statusMessage,
        creditsPerCall: dto.creditsPerCall || 0,
        priceYuan: dto.priceYuan ? new Prisma.Decimal(dto.priceYuan) : null,
        serviceType: dto.serviceType,
        sortOrder: dto.sortOrder || 0,
        isVisible: dto.isVisible ?? true,
        description: dto.description,
        metadata: dto.metadata || {},
      },
    });

    this.logger.log(`创建节点配置: ${dto.nodeKey}`);
    return config;
  }

  /**
   * 更新节点配置
   */
  async updateNodeConfig(nodeKey: string, dto: UpdateNodeConfigDto) {
    const existing = await this.prisma.nodeConfig.findUnique({
      where: { nodeKey },
    });

    if (!existing) {
      throw new NotFoundException(`节点配置不存在: ${nodeKey}`);
    }

    const updateData: Prisma.NodeConfigUpdateInput = {};

    if (dto.nameZh !== undefined) updateData.nameZh = dto.nameZh;
    if (dto.nameEn !== undefined) updateData.nameEn = dto.nameEn;
    if (dto.category !== undefined) updateData.category = dto.category;
    if (dto.status !== undefined) updateData.status = dto.status;
    if (dto.statusMessage !== undefined) updateData.statusMessage = dto.statusMessage;
    if (dto.creditsPerCall !== undefined) updateData.creditsPerCall = dto.creditsPerCall;
    if (dto.priceYuan !== undefined) {
      updateData.priceYuan = dto.priceYuan ? new Prisma.Decimal(dto.priceYuan) : null;
    }
    if (dto.serviceType !== undefined) updateData.serviceType = dto.serviceType;
    if (dto.sortOrder !== undefined) updateData.sortOrder = dto.sortOrder;
    if (dto.isVisible !== undefined) updateData.isVisible = dto.isVisible;
    if (dto.description !== undefined) updateData.description = dto.description;
    if (dto.metadata !== undefined) updateData.metadata = dto.metadata;

    const config = await this.prisma.nodeConfig.update({
      where: { nodeKey },
      data: updateData,
    });

    this.logger.log(`更新节点配置: ${nodeKey}`);
    return config;
  }

  /**
   * 删除节点配置
   */
  async deleteNodeConfig(nodeKey: string) {
    const existing = await this.prisma.nodeConfig.findUnique({
      where: { nodeKey },
    });

    if (!existing) {
      throw new NotFoundException(`节点配置不存在: ${nodeKey}`);
    }

    await this.prisma.nodeConfig.delete({
      where: { nodeKey },
    });

    this.logger.log(`删除节点配置: ${nodeKey}`);
    return { success: true };
  }

  private async syncNano21ModelPricing(): Promise<void> {
    const setting = await this.prisma.systemSetting.findUnique({ where: { key: MODEL_PROVIDER_MAPPING_SETTING_KEY } });
    if (!setting?.value?.trim()) return;
    try {
      const mapping = JSON.parse(setting.value);
      if (!Array.isArray(mapping?.models)) return;
      const upgraded = { ...mapping, models: mapping.models.map(normalizeNano21ModelPricing) };
      if (JSON.stringify(mapping) === JSON.stringify(upgraded)) return;
      // Preserve a concurrent admin edit rather than overwriting its flags.
      await this.prisma.systemSetting.updateMany({
        where: { key: MODEL_PROVIDER_MAPPING_SETTING_KEY, value: setting.value },
        data: { value: JSON.stringify(upgraded) },
      });
    } catch (error) {
      this.logger.warn(`Nano Banana 2.1 定价配置同步失败: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 批量初始化节点配置（用于首次部署）
   */
  async initializeDefaultConfigs() {
    await this.syncNano21ModelPricing();
    const defaultConfigs: NodeConfigDto[] = [
      // 输入节点 - 免费
      { nodeKey: 'textPrompt', nameZh: '提示词节点', nameEn: 'Prompt', category: 'input', sortOrder: 1, creditsPerCall: 0, description: '输入文本提示词' },
      { nodeKey: 'textPromptPro', nameZh: '高级提示词', nameEn: 'Prompt Pro', category: 'input', sortOrder: 2, creditsPerCall: 0, description: '支持多段提示词输入' },
      { nodeKey: 'image', nameZh: '图片节点', nameEn: 'Image', category: 'input', sortOrder: 3, creditsPerCall: 0, description: '上传或粘贴图片' },
      { nodeKey: 'imagePro', nameZh: '高级图片节点', nameEn: 'Image Pro', category: 'input', sortOrder: 4, creditsPerCall: 0, description: '支持多图输入' },
      { nodeKey: 'video', nameZh: '视频节点', nameEn: 'Video', category: 'input', sortOrder: 5, creditsPerCall: 0, description: '上传视频文件' },
      { nodeKey: 'textNote', nameZh: '文本便签', nameEn: 'Note', category: 'input', sortOrder: 6, creditsPerCall: 0, description: '纯文本记录' },
      { nodeKey: 'camera', nameZh: '相机节点', nameEn: 'Camera', category: 'input', sortOrder: 7, creditsPerCall: 0, description: '截取画布内容' },

      // 生图节点
      {
        nodeKey: 'generate',
        nameZh: '生成节点',
        nameEn: 'Generate',
        category: 'image',
        sortOrder: 10,
        creditsPerCall: 20,
        serviceType: 'gemini-2.5-image',
        priceYuan: 0.2,
        description: '文生图，按次计费',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-2.5-image'],
          managedModelKey: 'gemini-2.5-image',
          defaultData: { creditsPerCall: 20 },
        }),
      },
      {
        nodeKey: 'generate4',
        nameZh: '四图生成',
        nameEn: 'Generate 4',
        category: 'image',
        sortOrder: 11,
        creditsPerCall: 80,
        serviceType: 'gemini-2.5-image',
        priceYuan: 0.8,
        description: '一次生成4张图',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-2.5-image'],
          managedModelKey: 'gemini-2.5-image',
          defaultData: { creditsPerCall: 80 },
        }),
      },
      {
        nodeKey: 'generatePro',
        nameZh: '自定义节点',
        nameEn: 'Agent',
        category: 'image',
        sortOrder: 12,
        creditsPerCall: 60,
        serviceType: 'gemini-3-pro-image',
        priceYuan: 0.6,
        description: '高质量文生图',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-3-pro-image'],
          managedModelKey: 'gemini-3-pro-image',
          defaultData: { creditsPerCall: 60 },
        }),
      },
      {
        nodeKey: 'generatePro4',
        nameZh: '高级四图',
        nameEn: 'Generate Pro 4',
        category: 'image',
        sortOrder: 13,
        creditsPerCall: 240,
        serviceType: 'gemini-3-pro-image',
        priceYuan: 2.4,
        description: '高质量一次4张',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-3-pro-image'],
          managedModelKey: 'gemini-3-pro-image',
          defaultData: { creditsPerCall: 240 },
        }),
      },
      {
        nodeKey: 'generateReference',
        nameZh: '参考生成',
        nameEn: 'Reference',
        category: 'image',
        sortOrder: 14,
        creditsPerCall: 60,
        serviceType: 'gemini-image-blend',
        priceYuan: 0.6,
        description: '参考图生成',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-image-blend'],
          managedModelKey: 'gemini-image-blend',
          defaultData: { creditsPerCall: 60 },
        }),
      },
      { nodeKey: 'nano2', nameZh: 'Nano Banana 2.1', nameEn: 'Nano Banana 2.1', category: 'image' as const, sortOrder: 15, creditsPerCall: 20, priceYuan: 0.2, serviceType: 'gemini-3.1-image', description: 'Nano Banana 2.1，支持文生图及最多 14 张参考图', metadata: buildNano2Metadata() },
      ...[
        ['gptImage2', 'gpt-image-2', 'GPT-Image-2'],
        ['gptImage25', 'gpt-image-2.5-flare', 'GPT-Image-2.5'],
      ].map(([nodeKey, model, label]) => ({
        nodeKey,
        nameZh: label,
        nameEn: label,
        category: 'image' as const,
        sortOrder: 16,
        creditsPerCall: 20,
        serviceType: 'gpt-image-2',
        priceYuan: 0.2,
        description: `${label}，支持文生图/图生图，${nodeKey === 'gptImage25' ? '支持多张参考图' : '最多 16 张参考图'}`,
        metadata: {
          type: 'gptImage2',
          flowNodeType: 'gptImage2',
          ...(nodeKey === 'gptImage25' ? {
            paletteVariantKey: nodeKey,
            supportedModels: [...GPT_IMAGE_25_MODELS],
          } : {}),
          provider: 'nano2',
          model,
          aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '5:4', '4:5', '2:1', '1:2', '21:9'],
          resolutions: ['1K', '2K', '4K'],
          showResolutionSelector: true,
          showGoogleSearch: false,
          showGoogleImageSearch: false,
          maxReferenceImages: nodeKey === 'gptImage25' ? null : 16,
          ...buildManagedImageNodeMetadata({
            modelKeys: nodeKey === 'gptImage25'
              ? [...GPT_IMAGE_25_MODELS]
              : [model],
            managedModelKey: model,
            defaultData: {
              modelProvider: 'nano2',
              model,
              quality: nodeKey === 'gptImage25' ? undefined : 'low',
              aspectRatio: '1:1',
              resolution: '1K',
              officialFallback: false,
              maxReferenceImages: nodeKey === 'gptImage25' ? null : 16,
              googleSearch: false,
              googleImageSearch: false,
            },
          }),
        },
      })),

      // 视频生成节点
      // {
      //   nodeKey: 'klingVideo',
      //   nameZh: 'Kling视频生成',
      //   nameEn: 'Kling',
      //   category: 'video',
      //   sortOrder: 20,
      //   creditsPerCall: 600,
      //   serviceType: 'kling-video',
      //   priceYuan: 6,
      //   status: 'maintenance',
      //   statusMessage: '接口维护中',
      //   description: '可灵视频生成，按次计费',
      // },
      {
        nodeKey: 'kling26Video',
        nameZh: 'Kling 2.6视频生成',
        nameEn: 'Kling 2.6',
        category: 'video',
        sortOrder: 21,
        creditsPerCall: 600,
        serviceType: 'kling-2.6-video',
        priceYuan: 6,
        description: '可灵Kling 2.6视频生成，使用kling-v2-6模型',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'kling26Video',
              provider: 'kling',
              modelKeys: ['kling-2.6'],
              supportedModels: ['kling-v2-6'],
              defaultData: {
                provider: 'kling',
                klingModel: 'kling-v2-6',
                mode: 'std',
                sound: true,
                audioUrls: [],
                clipDuration: 5,
              },
            },
            {
              label: 'VOD Kling 2.6',
              modelName: 'Kling',
              modelVersion: '2.6',
              outputConfig: {
                aspectRatios: ['16:9', '9:16', '1:1'],
                durations: [5, 10],
                resolutions: ['720P', '1080P', '2K', '4K'],
                audioGeneration: true,
              },
              inputModes: ['text', 'image', 'start_end'],
              notes: ['Kling 2.6 首尾帧模式仅建议在静音场景下使用'],
            },
          ),
        },
      },
      {
        nodeKey: 'kling30Video',
        nameZh: 'Kling 3.0视频生成',
        nameEn: 'Kling 3.0',
        category: 'video',
        sortOrder: 22,
        creditsPerCall: 300,
        serviceType: 'kling-3.0-video',
        priceYuan: 3,
        description: '可灵Kling 3.0视频生成（std=720P/pro=1080P，3~15s，支持多镜头分镜）',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'klingVideo',
              provider: 'kling-o3',
              modelKeys: ['kling-3.0'],
              supportedModels: ['kling-v3-0'],
              defaultData: {
                provider: 'kling-o3',
                klingModel: 'kling-v3-0',
                vendorKey: 'tencent_vod',
                platformKey: 'tencent_vod',
                managedModelKey: 'kling-3.0',
                mode: 'std',
                resolution: '720P',
                sound: true,
                audioUrls: [],
                clipDuration: 5,
                klingStoryboardMode: 'single',
              },
              billingType: 'dynamic',
              durationRange: { min: 3, max: 15 },
            },
            {
              label: 'VOD Kling 3.0',
              modelName: 'Kling',
              modelVersion: '3.0',
              outputConfig: {
                aspectRatios: ['16:9', '9:16', '1:1'],
                durations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
                resolutions: ['720P', '1080P', '2K', '4K'],
                audioGeneration: true,
              },
              inputModes: ['text', 'image', 'start_end'],
              notes: [
                '该节点参数按腾讯 VOD AIGC 文档约束展示',
                'std=720P，pro=1080P，时长 3~15s',
                '支持单镜头、智能分镜、自定义分镜',
                '不支持指定音色（仅有声/无声）',
              ],
            },
          ),
        },
      },
      {
        nodeKey: 'klingO1Video',
        nameZh: 'Kling 3.0-Omni视频生成',
        nameEn: 'Kling 3.0-Omni',
        category: 'video',
        sortOrder: 23,
        creditsPerCall: 1600,
        serviceType: 'kling-o1-video',
        priceYuan: 16,
        description: '可灵Kling 3.0-Omni视频生成',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'klingO1Video',
              provider: 'kling-o3',
              modelKeys: ['kling-o3'],
              supportedModels: ['kling-o3'],
              defaultData: {
                provider: 'kling-o3',
                klingModel: 'kling-o3',
                mode: 'std',
                clipDuration: 5,
                klingStoryboardMode: 'single',
              },
              billingType: 'per_call',
              billingNote: '按次计费，16元/次',
              supportedModes: ['text2video', 'image2video', 'video_edit'],
              durationRange: { min: 3, max: 15 },
            },
            {
              label: 'VOD Kling 3.0-Omni',
              modelName: 'Kling',
              modelVersion: '3.0-Omni',
              outputConfig: {
                aspectRatios: ['16:9', '9:16', '1:1'],
                durations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
                resolutions: ['720P', '1080P', '2K', '4K'],
                audioGeneration: true,
              },
              inputModes: ['text', 'image', 'start_end', 'reference', 'reference_video'],
              notes: ['参考视频模式支持 3~10 秒且不支持 4K'],
            },
          ),
        },
      },
      {
        nodeKey: 'viduVideo',
        nameZh: 'Vidu视频生成',
        nameEn: 'Vidu',
        category: 'video',
        sortOrder: 24,
        creditsPerCall: 600,
        serviceType: 'vidu-video',
        priceYuan: 6,
        description: 'Vidu 视频生成（统一入口，含 Q2 / Q3）',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'viduVideo',
              provider: 'vidu',
              modelKeys: ['vidu-q2', 'vidu-q3'],
              supportedModels: ['q2', 'q3'],
              defaultData: {
                provider: 'vidu',
                viduModel: 'q2',
                resolution: '720p',
                clipDuration: 5,
              },
            },
            {
              label: 'VOD Vidu',
              modelName: 'Vidu',
              modelVersion: 'q2 / q3',
              outputConfig: {
                aspectRatios: ['16:9', '9:16', '3:4', '4:3', '1:1'],
                // VOD Q3 为 3-16s；具体变体由输入模式解析。
                durations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
                resolutions: ['720P', '1080P', '2K', '4K'],
              },
              inputModes: ['text', 'image', 'start_end', 'reference'],
              notes: ['Q2 / Q3 统一收拢到同一个 Vidu 节点', '仅使用正常模式，不提供错峰计价'],
            },
          ),
        },
      },
      {
        nodeKey: 'hailuoVideo',
        nameZh: '海螺 Hailuo',
        nameEn: 'Hailuo',
        category: 'video',
        sortOrder: 28,
        creditsPerCall: 0,
        serviceType: 'hailuo-video',
        priceYuan: 0,
        description: 'Hailuo 模型族节点；规格与价格由 new-api 动态提供',
        metadata: {
          type: 'hailuoVideo', provider: 'hailuo', modelKeys: ['hailuo-h3'], supportedModels: ['h3'],
          catalogEndpoint: '/api/ai/video-providers/hailuo/models', pricingSource: 'new-api',
          defaultData: { provider: 'hailuo', hailuoModel: 'h3', hailuoMode: 'reference', generateAudio: true, managedModelKey: 'hailuo-h3', vendorKey: 'tencent_vod', platformKey: 'tencent_vod', channelTier: 'vip', channelSelectionExplicit: true },
          managedRoutes: { modelKey: 'hailuo-h3', defaultVendor: 'tencent_vod', vendors: [{ vendorKey: 'tencent_vod', platformKey: 'tencent_vod', provider: 'hailuo', route: 'new_api', modelName: 'Hailuo', modelVersion: 'H3' }] },
        },
      },
      {
        nodeKey: 'doubaoVideo',
        nameZh: 'Seedance 1.5 Pro视频生成',
        nameEn: 'Seedance 1.5 Pro',
        category: 'video',
        sortOrder: 29,
        creditsPerCall: 600,
        serviceType: 'doubao-video',
        priceYuan: 6,
        description: 'Seedance 1.5 Pro视频，走火山方舟模型管理',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'doubaoVideo',
              provider: 'doubao',
              modelKeys: ['seedance-1.5'],
              supportedModels: ['seedance-1.5-pro'],
              defaultData: {
                provider: 'doubao',
                seedanceModel: 'seedance-1.5-pro',
                clipDuration: 5,
                resolution: '720P',
              },
            },
            {
              label: 'Ark Seedance 1.5-Pro',
              modelName: 'Seedance',
              modelVersion: '1.5-pro',
              outputConfig: {
                aspectRatios: ['16:9', '9:16', '1:1'],
                durations: [3, 4, 5, 6, 7, 8, 9, 10],
                resolutions: ['720P'],
              },
              inputModes: ['text', 'image'],
              notes: ['1.5-Pro 当前接入默认分辨率限制为 720P'],
            },
            {
              nodeKind: 'ark_video_generation',
              upstreamDomain: 'ark.cn-beijing.volces.com',
            },
          ),
        },
      },
      {
        nodeKey: 'seedance20Video',
        nameZh: 'Seedance 2.0视频生成',
        nameEn: 'Seedance 2.0',
        category: 'video',
        sortOrder: 30,
        creditsPerCall: SEEDANCE20_DEFAULT_CREDITS,
        serviceType: 'doubao-video',
        priceYuan: SEEDANCE20_DEFAULT_PRICE_YUAN,
        description: 'Seedance 2.0视频生成，走火山方舟模型管理',
        metadata: {
          catalogEndpoint: '/api/ai/video-providers/models?container=seedance',
          ...buildVodNodeMetadata(
            {
              type: 'doubaoVideo',
              provider: 'doubao',
              modelKeys: ['seedance-2.0'],
              supportedModels: SEEDANCE20_SUPPORTED_MODELS,
              defaultData: {
                provider: 'doubao',
                seedanceModel: 'seedance-2.0',
                clipDuration: 5,
                resolution: '720P',
                seedanceMode: 'text',
                generateAudio: true,
              },
            },
            {
              label: 'Ark Seedance 2.0',
              modelName: 'Seedance',
              modelVersion: '2.0',
              outputConfig: {
                aspectRatios: SEEDANCE20_ASPECT_RATIOS,
                durations: SEEDANCE20_DURATIONS,
                resolutions: SEEDANCE20_RESOLUTIONS,
                audioGeneration: true,
              },
              inputModes: SEEDANCE20_INPUT_MODES,
              notes: SEEDANCE20_NOTES,
            },
            {
              nodeKind: 'ark_video_generation',
              upstreamDomain: 'ark.cn-beijing.volces.com',
            },
          ),
        },
      },
      {
        nodeKey: 'seedVideo',
        nameZh: 'Seed 2.0视频生成',
        nameEn: 'Seed 2.0',
        category: 'video',
        sortOrder: 31,
        creditsPerCall: 600,
        serviceType: 'doubao-video',
        priceYuan: 6,
        description: 'Seed 2.0 系列视频生成，走火山方舟模型管理',
        metadata: {
          vipOnly: true,
          ...buildVodNodeMetadata(
            {
              type: 'seedVideo',
              provider: 'doubao',
              modelKeys: ['seedance-2.0'],
              supportedModels: SEED20_SUPPORTED_MODELS,
              billingType: 'by_model',
              modelPricing: {
                'seed-2.0-pro': { credits: 600, priceYuan: 6 },
                'seed-2.0-lite': { credits: 150, priceYuan: 1.5 },
                'seed-2.0-mini': { credits: 100, priceYuan: 1 },
              },
              defaultData: {
                provider: 'doubao',
                seedFamily: 'seed2',
                seedanceModel: 'seed-2.0-lite',
                clipDuration: 5,
                resolution: '720P',
                seedanceMode: 'reference_images',
                generateAudio: true,
                camerafixed: false,
                watermark: false,
              },
            },
            {
              label: 'Ark Seed 2.0',
              modelName: 'Seed',
              modelVersion: '2.0',
              outputConfig: {
                aspectRatios: SEEDANCE20_ASPECT_RATIOS,
                durations: SEEDANCE20_DURATIONS,
                resolutions: SEED20_RESOLUTIONS,
                audioGeneration: true,
              },
              inputModes: SEEDANCE20_INPUT_MODES,
              notes: SEED20_NOTES,
            },
            {
              nodeKind: 'ark_video_generation',
              upstreamDomain: 'ark.cn-beijing.volces.com',
            },
          ),
        },
      },
      {
        nodeKey: 'sora2Video',
        nameZh: 'Sora2 Pro视频生成',
        nameEn: 'Sora2 Pro',
        category: 'video',
        status: 'normal',
        sortOrder: 31,
        creditsPerCall: 900,
        serviceType: 'sora-sd',
        priceYuan: 9,
        description: 'OpenAI Sora2 Pro 视频，支持腾讯 VOD 路由',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'sora2Video',
              provider: 'sora2',
              modelKeys: ['sora-2'],
              supportedModels: ['sora-2', 'sora-2-pro'],
              defaultData: {
                generationType: 'sora2',
                model: 'sora-2-pro',
                clipDuration: 10,
                aspectRatio: '16:9',
                watermark: false,
                thumbnailEnabled: true,
                privateMode: false,
                storyboard: false,
              },
              billingType: 'by_model',
              modelPricing: {
                'sora-2': { credits: 200, priceYuan: 2 },
                'sora-2-vip': { credits: 200, priceYuan: 2 },
                'sora-2-pro': { credits: 750, priceYuan: 7.5 },
              },
            },
            {
              label: 'VOD Sora2 (OS)',
              modelName: 'OS',
              modelVersion: '2.0',
              outputConfig: {
                aspectRatios: ['16:9', '9:16', '1:1'],
                durations: [5, 10, 15],
                resolutions: ['720P', '1080P'],
                audioGeneration: true,
              },
              inputModes: ['text', 'image'],
              notes: [
                '使用腾讯云 VOD OS（Open-Sora）模型生成视频',
                '支持文生视频和图生视频模式',
                '视频时长支持 5/10/15 秒',
              ],
            },
          ),
        },
      },
      {
        nodeKey: 'sora2Character',
        nameZh: 'Sora2角色生成',
        nameEn: 'Sora2 Character',
        category: 'video',
        status: 'normal',
        sortOrder: 32,
        creditsPerCall: 0,
        description: '从视频中提取角色，供 Sora2 Pro 复用',
      },
      {
        nodeKey: 'wan26',
        nameZh: 'Wan2.6视频',
        nameEn: 'Wan2.6',
        category: 'video',
        sortOrder: 33,
        creditsPerCall: 600,
        serviceType: 'wan26-video',
        priceYuan: 6,
        description: '阿里Wan2.6视频生成',
      },
      {
        nodeKey: 'wan2R2V',
        nameZh: 'Wan2参考视频',
        nameEn: 'Wan2 Reference Video',
        category: 'video',
        sortOrder: 34,
        creditsPerCall: 600,
        serviceType: 'wan26-r2v',
        priceYuan: 6,
        description: '参考视频生成',
      },
      {
        nodeKey: 'wan30Video', nameZh: 'Wan3.0视频生成', nameEn: 'Wan3.0 Video',
        category: 'video', sortOrder: 35, creditsPerCall: 225,
        serviceType: 'wan30-video', priceYuan: 2.25,
        description: 'Wan3.0 文生 / 图生 / 参考视频生成，通过 new-api 阿里渠道生成',
        metadata: { ...buildVodNodeMetadata(
          { type: 'wan30Video', provider: 'new-api', supportedModels: ['wan3.0-video'],
            defaultData: { resolution: '480P', duration: 5, ratio: 'adaptive' } },
          { label: 'Wan 3.0', modelName: 'Wan', modelVersion: '3.0-video',
            outputConfig: { durations: [5, 10, 15, 20, 25, 30], resolutions: ['480P', '720P', '1080P'] },
            inputModes: ['text'], notes: ['当前开放文生视频，自适应画幅'] },
          { nodeKind: 'new_api_video_generation', upstreamDomain: 'dashscope.aliyuncs.com' },
        ) },
      },
      {
        nodeKey: 'wan27Video',
        nameZh: 'Wan2.7视频生成',
        nameEn: 'Wan2.7 I2V',
        category: 'video',
        sortOrder: 35,
        creditsPerCall: 600,
        serviceType: 'wan27-video',
        priceYuan: 6,
        description: '阿里百炼 Wan2.7 I2V 视频生成',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'wan27Video',
              provider: 'new-api',
              supportedModels: ['wan2.7-i2v'],
              defaultData: {
                vendorKey: 'new_api',
                platformKey: 'new_api',
                resolution: '1080P',
                duration: 5,
                promptExtend: true,
                watermark: false,
              },
            },
            {
              label: 'New API · DashScope Wan 2.7 I2V',
              modelName: 'Wan',
              modelVersion: '2.7-i2v',
              outputConfig: {
                durations: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
                resolutions: ['720P', '1080P'],
              },
              inputModes: ['text', 'first_frame', 'last_frame', 'first_clip', 'driving_audio'],
              notes: ['支持图像、视频片段、音频混合输入'],
            },
            {
              nodeKind: 'new_api_video_generation',
              upstreamDomain: 'dashscope.aliyuncs.com',
            },
          ),
        },
      },
      {
        nodeKey: 'happyhorseR2V',
        nameZh: '快乐马',
        nameEn: 'HappyHorse',
        category: 'video',
        sortOrder: 36,
        creditsPerCall: 600, // fallback；实际按 perSecondByResolution 动态计算
        serviceType: 'happyhorse-r2v-video',
        priceYuan: 6, // 5s/720P 节点默认档
        description: '阿里 HappyHorse 多图参考视频生成',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'happyhorseR2V',
              provider: 'new-api',
              supportedModels: [
                'happyhorse-1.0-t2v',
                'happyhorse-1.0-i2v',
                'happyhorse-1.0-r2v',
                'happyhorse-1.0-video-edit',
              ],
              defaultData: {
                vendorKey: 'new_api',
                platformKey: 'new_api',
                resolution: '720P',
                ratio: '16:9',
                duration: 5,
                watermark: false,
                referenceCount: 1,
              },
            },
            {
              label: 'New API · DashScope HappyHorse',
              modelName: 'HappyHorse',
              modelVersion: '1.0-r2v',
              outputConfig: {
                durations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
                resolutions: ['720P', '1080P'],
              },
              inputModes: ['reference_image_1_to_9'],
              notes: ['1~9 张参考图，prompt 用 character1/character2... 占位指代'],
            },
            {
              nodeKind: 'new_api_video_generation',
              upstreamDomain: 'dashscope.aliyuncs.com',
            },
          ),
        },
      },

      // 其他节点
      { nodeKey: 'videoAnalyze', nameZh: '视频分析节点', nameEn: 'Video Analysis', category: 'other', sortOrder: 30, creditsPerCall: 0, serviceType: 'gemini-video-analyze', priceYuan: 0, description: '视频分析动态计费（Seed 2.1 Pro/Lite/Turbo；兼容旧版 2.0，按真实时长）' },
      { nodeKey: 'videoFrameExtract', nameZh: '视频帧提取', nameEn: 'Frame Extract', category: 'other', sortOrder: 31, creditsPerCall: 0, description: '从视频提取帧，免费' },
      { nodeKey: 'videoToGif', nameZh: '视频转GIF', nameEn: 'Video to GIF', category: 'other', sortOrder: 32, creditsPerCall: 30, serviceType: 'video-to-gif', priceYuan: 0.3, description: '将视频片段转换为GIF' },
      { nodeKey: 'volcEnhanceVideo', nameZh: '视频画质增强', nameEn: 'Video Enhance', category: 'video', sortOrder: 33, creditsPerCall: 0, serviceType: 'volc-enhance-video', priceYuan: 0, description: '视频画质增强（超分）' },
      {
        nodeKey: 'analysis',
        nameZh: 'Image Chat',
        nameEn: 'Image Chat',
        category: 'other',
        sortOrder: 34,
        creditsPerCall: 10,
        serviceType: 'gemini-2.5-image-analyze',
        priceYuan: 0.1,
        description: '图像对话与提示词提取',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-2.5-image-analyze', 'gemini-image-analyze', 'gemini-3.1-image-analyze'],
          managedModelKey: 'gemini-2.5-image-analyze',
          defaultData: {
            creditsPerCall: 10,
          },
          nodeKind: 'ai_image_analysis',
        }),
      },
      { nodeKey: 'promptOptimize', nameZh: '提示词优化', nameEn: 'Optimize', category: 'other', sortOrder: 35, creditsPerCall: 5, serviceType: 'gemini-prompt-optimize', priceYuan: 0.02, description: 'AI优化提示词' },
      { nodeKey: 'textChat', nameZh: '文字对话', nameEn: 'Chat', category: 'other', sortOrder: 36, creditsPerCall: 5, serviceType: 'gemini-text', priceYuan: 0.02, description: 'AI文字对话' },
      { nodeKey: 'storyboardSplit', nameZh: '分镜拆解', nameEn: 'Storyboard', category: 'other', sortOrder: 37, creditsPerCall: 10, serviceType: 'gemini-text', priceYuan: 0.1, description: '拆解分镜脚本' },
      { nodeKey: 'imageGrid', nameZh: '图片拼接', nameEn: 'Grid', category: 'other', sortOrder: 38, creditsPerCall: 0, description: '拼接多张图片，免费' },
      { nodeKey: 'imageSplit', nameZh: '图片拆分', nameEn: 'Split', category: 'other', sortOrder: 39, creditsPerCall: 0, description: '拆分图片，免费' },
      { nodeKey: 'imageCompare', nameZh: '图片对比', nameEn: 'Image Compare', category: 'image', sortOrder: 40, creditsPerCall: 0, description: '多图并排、滑动、叠加与点按对比，免费' },
      { nodeKey: 'imageCompress', nameZh: '图片压缩', nameEn: 'Image Compress', category: 'other', sortOrder: 40, creditsPerCall: 0, description: '按档位压缩图片，免费' },
      { nodeKey: 'three', nameZh: '2D转3D', nameEn: '2D to 3D', category: 'other', sortOrder: 41, creditsPerCall: 200, serviceType: 'convert-2d-to-3d', priceYuan: 2, description: '图片转3D模型' },
      { nodeKey: 'seed3d', nameZh: 'Seed 3D', nameEn: 'Seed 3D', category: 'other', sortOrder: 42, creditsPerCall: 300, serviceType: 'convert-2d-to-3d', priceYuan: 3, description: 'Prompt/图片生成3D模型', metadata: { type: 'seed3d', flowNodeType: 'seed3d', defaultData: { model: '3.1', lowPoly: false, sketch: false } } },
      // 统一音频工作台（seed-audio/minimax 语音·音乐/腾讯配音/导入合一），常驻面板。
      // 计费按模式与时长由后端动态决定（seed-audio 经 new-api 单轨后扣），故不设固定 serviceType/价。
      { nodeKey: 'audioStudio', nameZh: '音频工作台', nameEn: 'Audio Studio', category: 'audio', sortOrder: 42, creditsPerCall: 0, description: '统一音频生成：语音/音乐/音效/配音/导入（按模式与时长计费）', metadata: buildAudioStudioNodeMetadata() },
    ];

    let created = 0;
    let skipped = 0;

    for (const config of defaultConfigs) {
      const existing = await this.prisma.nodeConfig.findUnique({
        where: { nodeKey: config.nodeKey },
      });

      if (!existing) {
        await this.createNodeConfig(config);
        created++;
      } else {
        skipped++;
      }
    }

    const unifiedGpt25 = defaultConfigs.find((config) => config.nodeKey === 'gptImage25');
    if (unifiedGpt25) {
      await this.prisma.nodeConfig.updateMany({
        where: { nodeKey: 'gptImage25' },
        data: { metadata: unifiedGpt25.metadata as Prisma.InputJsonValue, description: unifiedGpt25.description },
      });
    }

    // Update catalog defaults only; project nodes keep their saved model identity.
    await this.prisma.nodeConfig.updateMany({
      where: { nodeKey: 'nano2' },
      data: { nameZh: 'Nano Banana 2.1', nameEn: 'Nano Banana 2.1', creditsPerCall: 20, priceYuan: 0.2, description: 'Nano Banana 2.1，支持文生图及最多 14 张参考图', metadata: buildNano2Metadata() as Prisma.InputJsonValue },
    });

    // GPT-Image-2.5 统一入口；保留旧画布节点数据，只隐藏旧的独立目录入口。
    await this.prisma.nodeConfig.updateMany({
      where: { nodeKey: { in: ['gptImage25Flare', 'gptImage25Sunburst'] }, isVisible: true },
      data: { isVisible: false },
    });

    // 旧 4 个音频节点已合并为 audioStudio：隐藏旧节点，避免面板出现无法渲染/重名的旧卡片。
    // 幂等，每次启动执行；已迁移的画布节点在前端按别名映射为 audioStudio。
    const hidden = await this.prisma.nodeConfig.updateMany({
      where: {
        nodeKey: { in: ['minimaxSpeech', 'tencentSpeech', 'minimaxMusic', 'audioUpload'] },
        isVisible: true,
      },
      data: { isVisible: false },
    });

    // audioStudio 早期版本插入时没有托管元数据(modelKeys)；insert-missing 不会更新已存在行，
    // 导致前端拿不到 managedRoutes(模型下拉只剩“导入”)。这里幂等强制对齐其 metadata。
    await this.prisma.nodeConfig.updateMany({
      where: { nodeKey: 'audioStudio' },
      data: {
        category: 'audio',
        isVisible: true,
        metadata: buildAudioStudioNodeMetadata() as any,
      },
    });

    // 豆包视频分析现为动态计费：Seed 2.1 与显式旧版 2.0 均按真实时长。
    // 旧数据库里的 60 积分静态配置会让 palette / 历史节点继续显示固定价，
    // 因此启动时幂等清零；Gemini 固定档位由模型感知 resolver 单独给出。
    await this.prisma.nodeConfig.updateMany({
      where: { nodeKey: 'videoAnalyze' },
      data: {
        creditsPerCall: 0,
        priceYuan: new Prisma.Decimal(0),
        description: '视频分析动态计费（Seed 2.1 Pro/Lite/Turbo；兼容旧版 2.0，按真实时长）',
      },
    });

    this.logger.log(
      `节点配置初始化完成: 创建 ${created} 个, 跳过 ${skipped} 个, 隐藏旧音频节点 ${hidden.count} 个`,
    );
    return { created, skipped };
  }

  /**
   * 强制同步所有节点配置（覆盖已存在的配置）
   */
  async syncAllConfigs() {
    const defaultConfigs = await this.getDefaultConfigs();

    let created = 0;
    let updated = 0;

    for (const config of defaultConfigs) {
      const existing = await this.prisma.nodeConfig.findUnique({
        where: { nodeKey: config.nodeKey },
      });

      if (!existing) {
        await this.createNodeConfig(config);
        created++;
      } else {
        // 更新已存在的配置
        await this.prisma.nodeConfig.update({
          where: { nodeKey: config.nodeKey },
          data: {
            nameZh: config.nameZh,
            nameEn: config.nameEn,
            category: config.category || 'other',
            status: config.status || 'normal',
            statusMessage: config.statusMessage,
            creditsPerCall: config.creditsPerCall || 0,
            priceYuan: config.priceYuan ? new Prisma.Decimal(config.priceYuan) : null,
            serviceType: config.serviceType,
            sortOrder: config.sortOrder || 0,
            description: config.description,
            metadata: config.metadata || {},
          },
        });
        updated++;
      }
    }

    this.logger.log(`节点配置同步完成: 创建 ${created} 个, 更新 ${updated} 个`);
    return { created, updated };
  }

  /**
   * 获取默认配置列表
   */
  private async getDefaultConfigs(): Promise<NodeConfigDto[]> {
    return [
      // 输入节点 - 免费
      { nodeKey: 'textPrompt', nameZh: '提示词节点', nameEn: 'Prompt', category: 'input', sortOrder: 1, creditsPerCall: 0, description: '输入文本提示词' },
      { nodeKey: 'textPromptPro', nameZh: '高级提示词', nameEn: 'Prompt Pro', category: 'input', sortOrder: 2, creditsPerCall: 0, description: '支持多段提示词输入' },
      { nodeKey: 'image', nameZh: '图片节点', nameEn: 'Image', category: 'input', sortOrder: 3, creditsPerCall: 0, description: '上传或粘贴图片' },
      { nodeKey: 'imagePro', nameZh: '高级图片节点', nameEn: 'Image Pro', category: 'input', sortOrder: 4, creditsPerCall: 0, description: '支持多图输入' },
      { nodeKey: 'video', nameZh: '视频节点', nameEn: 'Video', category: 'input', sortOrder: 5, creditsPerCall: 0, description: '上传视频文件' },
      { nodeKey: 'textNote', nameZh: '文本便签', nameEn: 'Note', category: 'input', sortOrder: 6, creditsPerCall: 0, description: '纯文本记录' },
      { nodeKey: 'camera', nameZh: '相机节点', nameEn: 'Camera', category: 'input', sortOrder: 7, creditsPerCall: 0, description: '截取画布内容' },

      // 生图节点
      {
        nodeKey: 'generate',
        nameZh: '生成节点',
        nameEn: 'Generate',
        category: 'image',
        sortOrder: 10,
        creditsPerCall: 20,
        serviceType: 'gemini-2.5-image',
        priceYuan: 0.2,
        description: '文生图，按次计费',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-2.5-image'],
          managedModelKey: 'gemini-2.5-image',
          defaultData: { creditsPerCall: 20 },
        }),
      },
      {
        nodeKey: 'generate4',
        nameZh: '四图生成',
        nameEn: 'Generate 4',
        category: 'image',
        sortOrder: 11,
        creditsPerCall: 80,
        serviceType: 'gemini-2.5-image',
        priceYuan: 0.8,
        description: '一次生成4张图',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-2.5-image'],
          managedModelKey: 'gemini-2.5-image',
          defaultData: { creditsPerCall: 80 },
        }),
      },
      {
        nodeKey: 'generatePro',
        nameZh: '自定义节点',
        nameEn: 'Agent',
        category: 'image',
        sortOrder: 12,
        creditsPerCall: 60,
        serviceType: 'gemini-3-pro-image',
        priceYuan: 0.6,
        description: '高质量文生图',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-3-pro-image'],
          managedModelKey: 'gemini-3-pro-image',
          defaultData: { creditsPerCall: 60 },
        }),
      },
      {
        nodeKey: 'generatePro4',
        nameZh: '高级四图',
        nameEn: 'Generate Pro 4',
        category: 'image',
        sortOrder: 13,
        creditsPerCall: 240,
        serviceType: 'gemini-3-pro-image',
        priceYuan: 2.4,
        description: '高质量一次4张',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-3-pro-image'],
          managedModelKey: 'gemini-3-pro-image',
          defaultData: { creditsPerCall: 240 },
        }),
      },
      {
        nodeKey: 'generateReference',
        nameZh: '参考生成',
        nameEn: 'Reference',
        category: 'image',
        sortOrder: 14,
        creditsPerCall: 60,
        serviceType: 'gemini-image-blend',
        priceYuan: 0.6,
        description: '参考图生成',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-image-blend'],
          managedModelKey: 'gemini-image-blend',
          defaultData: { creditsPerCall: 60 },
        }),
      },
      { nodeKey: 'nano2', nameZh: 'Nano Banana 2.1', nameEn: 'Nano Banana 2.1', category: 'image' as const, sortOrder: 15, creditsPerCall: 20, priceYuan: 0.2, serviceType: 'gemini-3.1-image', description: 'Nano Banana 2.1，支持文生图及最多 14 张参考图', metadata: buildNano2Metadata() },
      ...[
        ['gptImage2', 'gpt-image-2', 'GPT-Image-2'],
        ['gptImage25', 'gpt-image-2.5-flare', 'GPT-Image-2.5'],
      ].map(([nodeKey, model, label]) => ({
        nodeKey,
        nameZh: label,
        nameEn: label,
        category: 'image' as const,
        sortOrder: 16,
        creditsPerCall: 20,
        serviceType: 'gpt-image-2',
        priceYuan: 0.2,
        description: `${label}，支持文生图/图生图，${nodeKey === 'gptImage25' ? '支持多张参考图' : '最多 16 张参考图'}`,
        metadata: {
          type: 'gptImage2',
          flowNodeType: 'gptImage2',
          ...(nodeKey === 'gptImage25' ? {
            paletteVariantKey: nodeKey,
            supportedModels: [...GPT_IMAGE_25_MODELS],
          } : {}),
          provider: 'nano2',
          model,
          aspectRatios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '5:4', '4:5', '2:1', '1:2', '21:9'],
          resolutions: ['1K', '2K', '4K'],
          showResolutionSelector: true,
          showGoogleSearch: false,
          showGoogleImageSearch: false,
          maxReferenceImages: nodeKey === 'gptImage25' ? null : 16,
          ...buildManagedImageNodeMetadata({
            modelKeys: nodeKey === 'gptImage25'
              ? [...GPT_IMAGE_25_MODELS]
              : [model],
            managedModelKey: model,
            defaultData: {
              modelProvider: 'nano2',
              model,
              quality: nodeKey === 'gptImage25' ? undefined : 'low',
              aspectRatio: '1:1',
              resolution: '1K',
              officialFallback: false,
              maxReferenceImages: nodeKey === 'gptImage25' ? null : 16,
              googleSearch: false,
              googleImageSearch: false,
            },
          }),
        },
      })),

      // 视频生成节点
      // {
      //   nodeKey: 'klingVideo',
      //   nameZh: 'Kling视频生成',
      //   nameEn: 'Kling',
      //   category: 'video',
      //   sortOrder: 20,
      //   creditsPerCall: 600,
      //   serviceType: 'kling-video',
      //   priceYuan: 6,
      //   status: 'maintenance',
      //   statusMessage: '接口维护中',
      //   description: '可灵视频生成，按次计费',
      // },
      {
        nodeKey: 'kling26Video',
        nameZh: 'Kling 2.6视频生成',
        nameEn: 'Kling 2.6',
        category: 'video',
        sortOrder: 21,
        creditsPerCall: 600,
        serviceType: 'kling-2.6-video',
        priceYuan: 6,
        description: '可灵Kling 2.6视频生成，使用kling-v2-6模型',
        metadata: {
          type: 'kling26Video',
          provider: 'kling',
          modelKeys: ['kling-2.6'],
          supportedModels: ['kling-v2-6'],
          defaultData: {
            provider: 'kling',
            klingModel: 'kling-v2-6',
            mode: 'std',
            sound: true,
            audioUrls: [],
          },
        },
      },
      {
        nodeKey: 'kling30Video',
        nameZh: 'Kling 3.0视频生成',
        nameEn: 'Kling 3.0',
        category: 'video',
        sortOrder: 22,
        creditsPerCall: 300,
        serviceType: 'kling-3.0-video',
        priceYuan: 3,
        description: '可灵Kling 3.0视频生成（std=720P/pro=1080P，3~15s，支持多镜头分镜）',
        metadata: {
          type: 'klingVideo',
          provider: 'kling-o3',
          modelKeys: ['kling-3.0'],
          supportedModels: ['kling-v3-0'],
          billingType: 'dynamic',
          durationRange: { min: 3, max: 15 },
          defaultData: {
            provider: 'kling-o3',
            klingModel: 'kling-v3-0',
            vendorKey: 'tencent_vod',
            platformKey: 'tencent_vod',
            managedModelKey: 'kling-3.0',
            mode: 'std',
            resolution: '720P',
            sound: true,
            audioUrls: [],
            clipDuration: 5,
            klingStoryboardMode: 'single',
          },
        },
      },
      {
        nodeKey: 'klingO1Video',
        nameZh: 'Kling 3.0-Omni视频生成',
        nameEn: 'Kling 3.0-Omni',
        category: 'video',
        sortOrder: 23,
        creditsPerCall: 1600,
        serviceType: 'kling-o1-video',
        priceYuan: 16,
        description: '可灵Kling 3.0-Omni视频生成',
        metadata: {
          type: 'klingO1Video',
          provider: 'kling-o3',
          modelKeys: ['kling-o3'],
          supportedModels: ['kling-o3'],
          defaultData: {
            provider: 'kling-o3',
            klingModel: 'kling-o3',
            mode: 'std',
            clipDuration: 5,
            klingStoryboardMode: 'single',
          },
          billingType: 'per_call',
          billingNote: '按次计费，16元/次',
          supportedModes: ['text2video', 'image2video', 'video_edit'],
          durationRange: { min: 3, max: 15 },
        },
      },
      {
        nodeKey: 'viduVideo',
        nameZh: 'Vidu视频生成',
        nameEn: 'Vidu',
        category: 'video',
        sortOrder: 24,
        creditsPerCall: 600,
        serviceType: 'vidu-video',
        priceYuan: 6,
        description: 'Vidu 视频生成（统一入口，含 Q2 / Q3 / Q3-Mix）',
        metadata: {
          type: 'viduVideo',
          provider: 'vidu',
          modelKeys: ['vidu-q2', 'vidu-q3'],
          supportedModels: ['q2', 'q3'],
          defaultData: {
            provider: 'vidu',
            viduModel: 'q2',
            resolution: '720p',
            style: 'general',
          },
        },
      },
      {
        nodeKey: 'hailuoVideo',
        nameZh: '海螺 Hailuo',
        nameEn: 'Hailuo',
        category: 'video',
        sortOrder: 28,
        creditsPerCall: 0,
        serviceType: 'hailuo-video',
        priceYuan: 0,
        description: 'Hailuo 模型族节点；规格与价格由 new-api 动态提供',
        metadata: {
          type: 'hailuoVideo', provider: 'hailuo', modelKeys: ['hailuo-h3'], supportedModels: ['h3'],
          catalogEndpoint: '/api/ai/video-providers/hailuo/models', pricingSource: 'new-api',
          defaultData: { provider: 'hailuo', hailuoModel: 'h3', hailuoMode: 'reference', generateAudio: true, managedModelKey: 'hailuo-h3', vendorKey: 'tencent_vod', platformKey: 'tencent_vod', channelTier: 'vip', channelSelectionExplicit: true },
          managedRoutes: { modelKey: 'hailuo-h3', defaultVendor: 'tencent_vod', vendors: [{ vendorKey: 'tencent_vod', platformKey: 'tencent_vod', provider: 'hailuo', route: 'new_api', modelName: 'Hailuo', modelVersion: 'H3' }] },
        },
      },
      {
        nodeKey: 'doubaoVideo',
        nameZh: 'Seedance 1.5 Pro视频生成',
        nameEn: 'Seedance 1.5 Pro',
        category: 'video',
        sortOrder: 29,
        creditsPerCall: 600,
        serviceType: 'doubao-video',
        priceYuan: 6,
        description: 'Seedance 1.5 Pro视频，走火山方舟模型管理',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'doubaoVideo',
              provider: 'doubao',
              modelKeys: ['seedance-1.5'],
              supportedModels: ['seedance-1.5-pro'],
              defaultData: {
                provider: 'doubao',
                seedanceModel: 'seedance-1.5-pro',
                camerafixed: false,
                watermark: false,
              },
            },
            {
              label: 'Ark Seedance 1.5-Pro',
              modelName: 'Seedance',
              modelVersion: '1.5-pro',
              outputConfig: {
                aspectRatios: ['16:9', '9:16', '1:1'],
                durations: [3, 4, 5, 6, 7, 8, 9, 10],
                resolutions: ['720P'],
              },
              inputModes: ['text', 'image'],
              notes: ['1.5-Pro 当前接入默认分辨率限制为 720P'],
            },
            {
              nodeKind: 'ark_video_generation',
              upstreamDomain: 'ark.cn-beijing.volces.com',
            },
          ),
        },
      },
      {
        nodeKey: 'seedance20Video',
        nameZh: 'Seedance 2.0视频生成',
        nameEn: 'Seedance 2.0',
        category: 'video',
        sortOrder: 30,
        creditsPerCall: SEEDANCE20_DEFAULT_CREDITS,
        serviceType: 'doubao-video',
        priceYuan: SEEDANCE20_DEFAULT_PRICE_YUAN,
        description: 'Seedance 2.0视频生成，走火山方舟模型管理',
        metadata: {
          catalogEndpoint: '/api/ai/video-providers/models?container=seedance',
          ...buildVodNodeMetadata(
            {
              type: 'doubaoVideo',
              provider: 'doubao',
              modelKeys: ['seedance-2.0'],
              supportedModels: SEEDANCE20_SUPPORTED_MODELS,
              defaultData: {
                provider: 'doubao',
                seedanceModel: 'seedance-2.0',
                clipDuration: 5,
                resolution: '720P',
                seedanceMode: 'text',
                generateAudio: true,
                camerafixed: false,
                watermark: false,
              },
            },
            {
              label: 'Ark Seedance 2.0',
              modelName: 'Seedance',
              modelVersion: '2.0',
              outputConfig: {
                aspectRatios: SEEDANCE20_ASPECT_RATIOS,
                durations: SEEDANCE20_DURATIONS,
                resolutions: SEEDANCE20_RESOLUTIONS,
                audioGeneration: true,
              },
              inputModes: SEEDANCE20_INPUT_MODES,
              notes: SEEDANCE20_NOTES,
            },
            {
              nodeKind: 'ark_video_generation',
              upstreamDomain: 'ark.cn-beijing.volces.com',
            },
          ),
        },
      },
      {
        nodeKey: 'seedVideo',
        nameZh: 'Seed 2.0视频生成',
        nameEn: 'Seed 2.0',
        category: 'video',
        sortOrder: 31,
        creditsPerCall: 600,
        serviceType: 'doubao-video',
        priceYuan: 6,
        description: 'Seed 2.0 系列视频生成，走火山方舟模型管理',
        metadata: {
          vipOnly: true,
          ...buildVodNodeMetadata(
            {
              type: 'seedVideo',
              provider: 'doubao',
              modelKeys: ['seedance-2.0'],
              supportedModels: SEED20_SUPPORTED_MODELS,
              billingType: 'by_model',
              modelPricing: {
                'seed-2.0-pro': { credits: 600, priceYuan: 6 },
                'seed-2.0-lite': { credits: 150, priceYuan: 1.5 },
                'seed-2.0-mini': { credits: 100, priceYuan: 1 },
              },
              defaultData: {
                provider: 'doubao',
                seedFamily: 'seed2',
                seedanceModel: 'seed-2.0-lite',
                clipDuration: 5,
                resolution: '720P',
                seedanceMode: 'reference_images',
                generateAudio: true,
                camerafixed: false,
                watermark: false,
              },
            },
            {
              label: 'Ark Seed 2.0',
              modelName: 'Seed',
              modelVersion: '2.0',
              outputConfig: {
                aspectRatios: SEEDANCE20_ASPECT_RATIOS,
                durations: SEEDANCE20_DURATIONS,
                resolutions: SEED20_RESOLUTIONS,
                audioGeneration: true,
              },
              inputModes: SEEDANCE20_INPUT_MODES,
              notes: SEED20_NOTES,
            },
            {
              nodeKind: 'ark_video_generation',
              upstreamDomain: 'ark.cn-beijing.volces.com',
            },
          ),
        },
      },
      {
        nodeKey: 'sora2Video',
        nameZh: 'Sora2 Pro视频生成',
        nameEn: 'Sora2 Pro',
        category: 'video',
        status: 'normal',
        sortOrder: 31,
        creditsPerCall: 900,
        serviceType: 'sora-sd',
        priceYuan: 9,
        description: 'OpenAI Sora2 Pro 视频，支持腾讯 VOD 路由',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'sora2Video',
              provider: 'sora2',
              modelKeys: ['sora-2'],
              supportedModels: ['sora-2', 'sora-2-pro'],
              defaultData: {
                generationType: 'sora2',
                model: 'sora-2-pro',
                clipDuration: 10,
                aspectRatio: '16:9',
                watermark: false,
                thumbnailEnabled: true,
                privateMode: false,
                storyboard: false,
              },
              billingType: 'by_model',
              modelPricing: {
                'sora-2': { credits: 200, priceYuan: 2 },
                'sora-2-vip': { credits: 200, priceYuan: 2 },
                'sora-2-pro': { credits: 750, priceYuan: 7.5 },
              },
            },
            {
              label: 'VOD Sora2 (OS)',
              modelName: 'OS',
              modelVersion: '2.0',
              outputConfig: {
                aspectRatios: ['16:9', '9:16', '1:1'],
                durations: [5, 10, 15],
                resolutions: ['720P', '1080P'],
                audioGeneration: true,
              },
              inputModes: ['text', 'image'],
              notes: [
                '使用腾讯云 VOD OS（Open-Sora）模型生成视频',
                '支持文生视频和图生视频模式',
                '视频时长支持 5/10/15 秒',
              ],
            },
          ),
        },
      },
      {
        nodeKey: 'sora2Character',
        nameZh: 'Sora2角色生成',
        nameEn: 'Sora2 Character',
        category: 'video',
        status: 'normal',
        sortOrder: 32,
        creditsPerCall: 0,
        description: '从视频中提取角色，供 Sora2 Pro 复用',
      },
      {
        nodeKey: 'wan26',
        nameZh: 'Wan2.6视频',
        nameEn: 'Wan2.6',
        category: 'video',
        sortOrder: 33,
        creditsPerCall: 600,
        serviceType: 'wan26-video',
        priceYuan: 6,
        description: '阿里Wan2.6视频生成',
      },
      {
        nodeKey: 'wan2R2V',
        nameZh: 'Wan2参考视频',
        nameEn: 'Wan2 Reference Video',
        category: 'video',
        sortOrder: 34,
        creditsPerCall: 600,
        serviceType: 'wan26-r2v',
        priceYuan: 6,
        description: '参考视频生成',
      },
      {
        nodeKey: 'wan30Video', nameZh: 'Wan3.0视频生成', nameEn: 'Wan3.0 Video',
        category: 'video', sortOrder: 35, creditsPerCall: 225,
        serviceType: 'wan30-video', priceYuan: 2.25,
        description: 'Wan3.0 文生 / 图生 / 参考视频生成，通过 new-api 阿里渠道生成',
        metadata: { ...buildVodNodeMetadata(
          { type: 'wan30Video', provider: 'new-api', supportedModels: ['wan3.0-video'],
            defaultData: { resolution: '480P', duration: 5, ratio: 'adaptive' } },
          { label: 'Wan 3.0', modelName: 'Wan', modelVersion: '3.0-video',
            outputConfig: { durations: [5, 10, 15, 20, 25, 30], resolutions: ['480P', '720P', '1080P'] },
            inputModes: ['text'], notes: ['当前开放文生视频，自适应画幅'] },
          { nodeKind: 'new_api_video_generation', upstreamDomain: 'dashscope.aliyuncs.com' },
        ) },
      },
      {
        nodeKey: 'wan27Video',
        nameZh: 'Wan2.7视频生成',
        nameEn: 'Wan2.7 I2V',
        category: 'video',
        sortOrder: 35,
        creditsPerCall: 600,
        serviceType: 'wan27-video',
        priceYuan: 6,
        description: '阿里百炼 Wan2.7 I2V 视频生成',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'wan27Video',
              provider: 'new-api',
              supportedModels: ['wan2.7-i2v'],
              defaultData: {
                vendorKey: 'new_api',
                platformKey: 'new_api',
                resolution: '1080P',
                duration: 5,
                promptExtend: true,
                watermark: false,
              },
            },
            {
              label: 'New API · DashScope Wan 2.7 I2V',
              modelName: 'Wan',
              modelVersion: '2.7-i2v',
              outputConfig: {
                durations: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
                resolutions: ['720P', '1080P'],
              },
              inputModes: ['text', 'first_frame', 'last_frame', 'first_clip', 'driving_audio'],
              notes: ['支持图像、视频片段、音频混合输入'],
            },
            {
              nodeKind: 'new_api_video_generation',
              upstreamDomain: 'dashscope.aliyuncs.com',
            },
          ),
        },
      },
      {
        nodeKey: 'happyhorseR2V',
        nameZh: '快乐马',
        nameEn: 'HappyHorse',
        category: 'video',
        sortOrder: 36,
        creditsPerCall: 600, // fallback；实际按 perSecondByResolution 动态计算
        serviceType: 'happyhorse-r2v-video',
        priceYuan: 6, // 5s/720P 节点默认档
        description: '阿里 HappyHorse 多图参考视频生成',
        metadata: {
          ...buildVodNodeMetadata(
            {
              type: 'happyhorseR2V',
              provider: 'new-api',
              supportedModels: [
                'happyhorse-1.0-t2v',
                'happyhorse-1.0-i2v',
                'happyhorse-1.0-r2v',
                'happyhorse-1.0-video-edit',
              ],
              defaultData: {
                vendorKey: 'new_api',
                platformKey: 'new_api',
                resolution: '720P',
                ratio: '16:9',
                duration: 5,
                watermark: false,
                referenceCount: 1,
              },
            },
            {
              label: 'New API · DashScope HappyHorse',
              modelName: 'HappyHorse',
              modelVersion: '1.0-r2v',
              outputConfig: {
                durations: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
                resolutions: ['720P', '1080P'],
              },
              inputModes: ['reference_image_1_to_9'],
              notes: ['1~9 张参考图，prompt 用 character1/character2... 占位指代'],
            },
            {
              nodeKind: 'new_api_video_generation',
              upstreamDomain: 'dashscope.aliyuncs.com',
            },
          ),
        },
      },

      // 其他节点
      { nodeKey: 'videoAnalyze', nameZh: '视频分析节点', nameEn: 'Video Analysis', category: 'other', sortOrder: 30, creditsPerCall: 0, serviceType: 'gemini-video-analyze', priceYuan: 0, description: '视频分析动态计费（Seed 2.1 Pro/Lite/Turbo；兼容旧版 2.0，按真实时长）' },
      { nodeKey: 'videoFrameExtract', nameZh: '视频帧提取', nameEn: 'Frame Extract', category: 'other', sortOrder: 31, creditsPerCall: 0, description: '从视频提取帧，免费' },
      { nodeKey: 'videoToGif', nameZh: '视频转GIF', nameEn: 'Video to GIF', category: 'other', sortOrder: 32, creditsPerCall: 30, serviceType: 'video-to-gif', priceYuan: 0.3, description: '将视频片段转换为GIF' },
      { nodeKey: 'volcEnhanceVideo', nameZh: '视频画质增强', nameEn: 'Video Enhance', category: 'video', sortOrder: 33, creditsPerCall: 0, serviceType: 'volc-enhance-video', priceYuan: 0, description: '视频画质增强（超分）' },
      {
        nodeKey: 'analysis',
        nameZh: 'Image Chat',
        nameEn: 'Image Chat',
        category: 'other',
        sortOrder: 34,
        creditsPerCall: 10,
        serviceType: 'gemini-2.5-image-analyze',
        priceYuan: 0.1,
        description: '图像对话与提示词提取',
        metadata: buildManagedImageNodeMetadata({
          modelKeys: ['gemini-2.5-image-analyze', 'gemini-image-analyze', 'gemini-3.1-image-analyze'],
          managedModelKey: 'gemini-2.5-image-analyze',
          defaultData: {
            creditsPerCall: 10,
          },
          nodeKind: 'ai_image_analysis',
        }),
      },
      { nodeKey: 'promptOptimize', nameZh: '提示词优化', nameEn: 'Optimize', category: 'other', sortOrder: 35, creditsPerCall: 5, serviceType: 'gemini-prompt-optimize', priceYuan: 0.02, description: 'AI优化提示词' },
      { nodeKey: 'textChat', nameZh: '文字对话', nameEn: 'Chat', category: 'other', sortOrder: 36, creditsPerCall: 5, serviceType: 'gemini-text', priceYuan: 0.02, description: 'AI文字对话' },
      { nodeKey: 'storyboardSplit', nameZh: '分镜拆解', nameEn: 'Storyboard', category: 'other', sortOrder: 37, creditsPerCall: 10, serviceType: 'gemini-text', priceYuan: 0.1, description: '拆解分镜脚本' },
      { nodeKey: 'imageGrid', nameZh: '图片拼接', nameEn: 'Grid', category: 'other', sortOrder: 38, creditsPerCall: 0, description: '拼接多张图片，免费' },
      { nodeKey: 'imageSplit', nameZh: '图片拆分', nameEn: 'Split', category: 'other', sortOrder: 39, creditsPerCall: 0, description: '拆分图片，免费' },
      { nodeKey: 'imageCompare', nameZh: '图片对比', nameEn: 'Image Compare', category: 'image', sortOrder: 40, creditsPerCall: 0, description: '多图并排、滑动、叠加与点按对比，免费' },
      { nodeKey: 'imageCompress', nameZh: '图片压缩', nameEn: 'Image Compress', category: 'other', sortOrder: 40, creditsPerCall: 0, description: '按档位压缩图片，免费' },
      { nodeKey: 'three', nameZh: '2D转3D', nameEn: '2D to 3D', category: 'other', sortOrder: 41, creditsPerCall: 200, serviceType: 'convert-2d-to-3d', priceYuan: 2, description: '图片转3D模型' },
      { nodeKey: 'seed3d', nameZh: 'Seed 3D', nameEn: 'Seed 3D', category: 'other', sortOrder: 42, creditsPerCall: 300, serviceType: 'convert-2d-to-3d', priceYuan: 3, description: 'Prompt/图片生成3D模型', metadata: { type: 'seed3d', flowNodeType: 'seed3d', defaultData: { model: '3.1', lowPoly: false, sketch: false } } },
      // 统一音频工作台，常驻面板（详见 initializeDefaultConfigs 注释）。
      { nodeKey: 'audioStudio', nameZh: '音频工作台', nameEn: 'Audio Studio', category: 'audio', sortOrder: 42, creditsPerCall: 0, description: '统一音频生成：语音/音乐/音效/配音/导入（按模式与时长计费）', metadata: buildAudioStudioNodeMetadata() },
    ];
  }

  /**
   * 根据 serviceType 获取积分消耗
   */
  async getCreditsForService(serviceType: string): Promise<number | null> {
    const config = await this.prisma.nodeConfig.findFirst({
      where: { serviceType },
    });
    return config?.creditsPerCall ?? null;
  }
}
