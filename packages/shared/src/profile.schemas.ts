import { z } from 'zod';
import { isValidUsername } from './constants.js';

export const ProfileVisibilitySchema = z.enum(['PUBLIC', 'PRIVATE']);
export type ProfileVisibilityDto = z.infer<typeof ProfileVisibilitySchema>;

export const ProfileLinkItemSchema = z.object({
  label: z.string().trim().min(1).max(40),
  url: z
    .string()
    .trim()
    .url()
    .max(512)
    .refine(
      (u) => u.startsWith('https://') || u.startsWith('http://'),
      'URL must use http or https',
    ),
});
export type ProfileLinkItem = z.infer<typeof ProfileLinkItemSchema>;

export const ClaimUsernameSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .refine(
      isValidUsername,
      'Username must be 3-30 chars (lowercase letters, numbers, _ or -, no leading/trailing symbol) and not reserved',
    ),
});
export type ClaimUsernameDto = z.infer<typeof ClaimUsernameSchema>;

export const UpdateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(80).nullable().optional(),
  avatarUrl: z
    .string()
    .trim()
    .url()
    .max(512)
    .refine((u) => u.startsWith('https://') || u.startsWith('http://'))
    .nullable()
    .optional(),
  headline: z.string().trim().max(160).nullable().optional(),
  bio: z.string().trim().max(1000).nullable().optional(),
  skills: z.array(z.string().trim().min(1).max(40)).max(25).optional(),
  location: z.string().trim().max(120).nullable().optional(),
  links: z.array(ProfileLinkItemSchema).max(10).optional(),
  visibility: ProfileVisibilitySchema.optional(),
});
export type UpdateProfileDto = z.infer<typeof UpdateProfileSchema>;

export interface PublicProfileDto {
  veyrithId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  headline: string | null;
  bio: string | null;
  skills: string[];
  location: string | null;
  links: ProfileLinkItem[];
  visibility: 'PUBLIC';
  createdAt: string;
}

export interface PrivateUserDto {
  veyrithId: string;
  email: string;
  emailVerifiedAt: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  username: string | null;
  reservedUsernames: string[];
  profile: {
    displayName: string | null;
    avatarUrl: string | null;
    headline: string | null;
    bio: string | null;
    skills: string[];
    location: string | null;
    links: ProfileLinkItem[];
    visibility: 'PUBLIC' | 'PRIVATE';
  };
  createdAt: string;
}
