import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsEnum, IsNumber, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

const isSeedance25Model = (value: unknown): boolean => {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return [
    'seedance-2.5',
    'seedance-2-5',
    'doubao-seedance-2-5',
    'doubao-seedance-2-5-260628',
    'doubao-seedance-2.5',
    '2.5',
  ].includes(normalized);
};

export type ReferenceImageItem =
  | string
  | {
      url: string;
      volcAssetId?: string;
      volcAssetStatus?: 'processing' | 'active' | 'failed';
      volcAssetKind?: 'bio-auth';
    };

export type Seedance25OmniReferenceTaskType =
  | 'auto'
  | 'reference'
  | 'edit'
  | 'extend';

export class VideoProviderRequestDto {
  @ApiProperty({ description: 'Provider' })
  @IsEnum(['kling', 'kling-2.6', 'kling-o3', 'vidu', 'viduq3-pro', 'doubao', 'wan2.7', 'hailuo', 'new-api'])
  provider!: 'kling' | 'kling-2.6' | 'kling-o3' | 'vidu' | 'viduq3-pro' | 'doubao' | 'wan2.7' | 'hailuo' | 'new-api';

  @ApiProperty({ description: 'Hailuo model version', required: false })
  @IsOptional()
  @IsString()
  hailuoModel?: string;

  @ApiProperty({
    description:
      'Video generation mode (Vidu/Kling/Seedance specific values)',
    required: false,
  })
  @IsOptional()
  @IsString()
  videoMode?: string;

  @ApiProperty({ description: 'Prompt', required: false })
  @IsOptional()
  @IsString()
  // Seedance 2.5 is passed through without Tanva's legacy 5000-character cap.
  // Other providers retain their existing defensive request constraint.
  @ValidateIf((dto: VideoProviderRequestDto) => !isSeedance25Model(dto.seedanceModel))
  @MaxLength(5000)
  prompt?: string;

  @ApiProperty({ description: 'Negative prompt (Kling omni)', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(2500)
  negativePrompt?: string;

  @ApiProperty({ description: 'Reference image URL list', required: false, type: [String] })
  @IsOptional()
  @IsArray()
  referenceImages?: ReferenceImageItem[];

  @ApiProperty({
    description: 'Element/character reference image URL list (Kling omni element_list)',
    required: false,
    type: [String],
  })
  @IsOptional()
  @IsArray()
  elementImages?: ReferenceImageItem[];

  @ApiProperty({ description: 'Element/character name referenced via @name (Kling omni)', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  elementName?: string;

  @ApiProperty({ description: 'Element/character description (Kling omni)', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  elementDescription?: string;

  @ApiProperty({ description: 'Audio URL list', required: false, type: [String] })
  @IsOptional()
  @IsString({ each: true })
  audioUrls?: string[];

  @ApiProperty({ description: 'Reference video URL list', required: false, type: [String] })
  @IsOptional()
  @IsString({ each: true })
  referenceVideos?: string[];

  @ApiProperty({ description: 'Reference video URL', required: false })
  @IsOptional()
  @IsString()
  referenceVideo?: string;

  @ApiProperty({ description: 'Reference video type (feature/base)', required: false })
  @IsOptional()
  @IsString()
  referenceVideoType?: 'feature' | 'base';

  @ApiProperty({ description: 'Keep original sound (yes/no)', required: false })
  @IsOptional()
  @IsString()
  keepOriginalSound?: 'yes' | 'no';

  @ApiProperty({ description: 'Aspect ratio', required: false })
  @IsOptional()
  @IsString()
  aspectRatio?: string;

  @ApiProperty({ description: 'Duration in seconds', required: false })
  @IsOptional()
  @IsNumber()
  duration?: number;

  @ApiProperty({ description: 'Resolution', required: false })
  @IsOptional()
  @IsString()
  resolution?: string;

  @ApiProperty({ description: 'Style (Vidu)', required: false })
  @IsOptional()
  @IsString()
  style?: string;

  @ApiProperty({ description: 'Provider mode (e.g. Kling std/pro)', required: false })
  @IsOptional()
  @IsString()
  mode?: string;

  @ApiProperty({ description: 'Kling model version', required: false })
  @IsOptional()
  @IsString()
  klingModel?: string;

  @ApiProperty({ description: 'Vidu model version (q2/q3)', required: false })
  @IsOptional()
  @IsString()
  viduModel?: string;

  @ApiProperty({ description: 'Vidu concrete model variant for billing/logging', required: false })
  @IsOptional()
  @IsString()
  viduModelVariant?: string;

  @ApiProperty({ description: 'Seedance model version', required: false })
  @IsOptional()
  @IsString()
  seedanceModel?: string;

  @ApiProperty({
    description:
      'Seedance 2.5 omni-reference task type hint. The model still verifies prompt intent asynchronously.',
    required: false,
    enum: ['auto', 'reference', 'edit', 'extend'],
  })
  @IsOptional()
  @IsEnum(['auto', 'reference', 'edit', 'extend'])
  omniReferenceTaskType?: Seedance25OmniReferenceTaskType;

  @ApiProperty({
    description: 'Seed2 token pricing tier for input context window (le32k/gt32k_le128k/gt128k_le256k)',
    required: false,
  })
  @IsOptional()
  @IsString()
  seed2InputTier?: string;

  @ApiProperty({ description: 'Deprecated: canvas VOD requests always use normal pricing', required: false })
  @IsOptional()
  @IsBoolean()
  offPeak?: boolean;

  @ApiProperty({ description: 'Camera fixed (Seedance 1.5 Pro)', required: false })
  @IsOptional()
  @IsBoolean()
  camerafixed?: boolean;

  @ApiProperty({ description: 'Watermark (Seedance)', required: false })
  @IsOptional()
  @IsBoolean()
  watermark?: boolean;

  @ApiProperty({ description: 'Generate audio (Seedance 2.0 / dynamic new-api models)', required: false })
  @IsOptional()
  @IsBoolean()
  generateAudio?: boolean;

  @ApiProperty({ description: 'Optional random seed for reproducible video generation', required: false })
  @IsOptional()
  @IsNumber()
  seed?: number;

  @ApiProperty({ description: 'Generate sound (Kling)', required: false })
  @IsOptional()
  @IsString()
  sound?: string;

  @ApiProperty({
    description: 'Tencent Kling 3.0/3.0-Omni storyboard mode: single/intelligence/customize',
    required: false,
  })
  @IsOptional()
  @IsString()
  klingStoryboardMode?: string;

  @ApiProperty({
    description: 'Tencent Kling custom storyboard script JSON array',
    required: false,
  })
  @IsOptional()
  @IsString()
  @MaxLength(6000)
  klingStoryboardScript?: string;

  @ApiProperty({ description: 'Managed routing modelKey', required: false })
  @IsOptional()
  @IsString()
  managedModelKey?: string;

  @ApiProperty({ description: 'Managed routing vendorKey', required: false })
  @IsOptional()
  @IsString()
  vendorKey?: string;

  @ApiProperty({ description: 'Managed routing platformKey', required: false })
  @IsOptional()
  @IsString()
  platformKey?: string;

  @ApiProperty({ description: 'Explicit video channel tier', required: false, enum: ['default', 'vip'] })
  @IsOptional()
  @IsEnum(['default', 'vip'])
  channelTier?: 'default' | 'vip';

  @ApiProperty({ description: 'Client project identity for active-node gating', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientProjectId?: string;

  @ApiProperty({ description: 'Client Flow node identity for active-node gating', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  clientNodeId?: string;

  @ApiProperty({ description: 'Client run identity for diagnostics', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientRunId?: string;

  @ApiProperty({ description: 'Client run source for diagnostics', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  runSource?: string;

  @ApiProperty({ description: 'Browser tab identity for diagnostics', required: false })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clientTabId?: string;
}
