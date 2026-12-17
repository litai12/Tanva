import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export const PROMPT_MEDIA_TYPES = ['image', 'video'] as const;
export const PROMPT_LIBRARY_SOURCES = ['custom'] as const;

export type PromptMediaType = (typeof PROMPT_MEDIA_TYPES)[number];
export type PromptLibrarySource = (typeof PROMPT_LIBRARY_SOURCES)[number];

export class ListUserPromptsDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  query?: string;

  @IsOptional()
  @IsIn(PROMPT_MEDIA_TYPES)
  mediaType?: PromptMediaType;
}

export class CreateUserPromptDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1_000)
  description?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50_000)
  promptText!: string;

  @IsIn(PROMPT_MEDIA_TYPES)
  mediaType!: PromptMediaType;

  @IsOptional()
  @IsString()
  @MaxLength(2_048)
  previewUrl?: string;
}

export class UpdateUserPromptDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1_000)
  description?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50_000)
  promptText?: string;

  @IsOptional()
  @IsIn(PROMPT_MEDIA_TYPES)
  mediaType?: PromptMediaType;

  @IsOptional()
  @IsString()
  @MaxLength(2_048)
  previewUrl?: string;
}

export class SetPromptFavoriteDto {
  @IsBoolean()
  favorite!: boolean;
}
