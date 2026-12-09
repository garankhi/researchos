import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '@researchos/database';
import { domainErrorCodes } from '@researchos/error-codes';
import { describe, expect, it, vi } from 'vitest';
import { CodedHttpException } from '../../common/errors/error-codes.js';
import { ObjectStorageService } from '../storage/object-storage.service.js';
import { ReferenceController } from './reference.controller.js';
import { ReferenceService } from './reference.service.js';

describe('ReferenceController', () => {
  const mockInstitution = {
    id: '11111111-1111-1111-1111-111111111111',
    ror: '03esj4g97',
    name: 'FPT University',
    name_vi: 'Trường Đại học FPT',
    country_code: 'VN',
    country_subdivision_code: 'HN',
    city: 'Hanoi',
    types: ['education'],
    logo_storage_key: null,
  };

  const mockDepartment = {
    id: '22222222-2222-2222-2222-222222222222',
    internal_code: 'FPTU-KTT',
    name: 'Faculty of Information Technology',
    name_vi: 'Khoa Công nghệ Thông tin',
    institution_id: null,
  };

  const mockPosition = {
    id: '33333333-3333-3333-3333-333333333333',
    internal_code: 'LECTURER',
    name: 'Lecturer',
    name_vi: 'Giảng viên',
  };

  const createPrismaMock = () => ({
    institutions: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    departments: {
      findMany: vi.fn(),
    },
    positions: {
      findMany: vi.fn(),
    },
    $queryRaw: vi.fn(),
  });

  const setupController = async (
    prismaMock: ReturnType<typeof createPrismaMock>,
  ) => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ReferenceController],
      providers: [
        ReferenceService,
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: ObjectStorageService,
          useValue: { adapter: { getObject: vi.fn() } },
        },
      ],
    }).compile();

    return moduleRef.get<ReferenceController>(ReferenceController);
  };

  describe('findInstitutions', () => {
    it('lists the institutions by name when no term is given', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.institutions.findMany.mockResolvedValue([mockInstitution]);
      const controller = await setupController(prismaMock);

      const result = await controller.findInstitutions({});

      expect(prismaMock.institutions.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { is_active: true },
          orderBy: { name: 'asc' },
        }),
      );
      expect(result).toEqual([
        {
          id: mockInstitution.id,
          ror: mockInstitution.ror,
          name: mockInstitution.name,
          nameVi: mockInstitution.name_vi,
          countryCode: mockInstitution.country_code,
          countrySubdivisionCode: mockInstitution.country_subdivision_code,
          city: mockInstitution.city,
          types: mockInstitution.types,
          logoUrl: null,
        },
      ]);
    });

    it('narrows the list to one country', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.institutions.findMany.mockResolvedValue([]);
      const controller = await setupController(prismaMock);

      await controller.findInstitutions({ countryCode: 'VN' });

      expect(prismaMock.institutions.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { is_active: true, country_code: 'VN' },
        }),
      );
    });

    it('searches the folded search text when a term is given', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.$queryRaw.mockResolvedValue([
        {
          id: mockInstitution.id,
          ror: mockInstitution.ror,
          name: mockInstitution.name,
          name_vi: mockInstitution.name_vi,
          country_code: mockInstitution.country_code,
          country_subdivision_code: mockInstitution.country_subdivision_code,
          city: mockInstitution.city,
          types: mockInstitution.types,
          rank: 0.63,
        },
      ]);
      const controller = await setupController(prismaMock);

      const result = await controller.findInstitutions({
        q: 'Trường Đại học FPT',
      });

      expect(prismaMock.$queryRaw).toHaveBeenCalled();
      expect(result[0]?.name).toBe('FPT University');
    });
  });

  describe('findInstitution', () => {
    it('returns the institution', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.institutions.findFirst.mockResolvedValue(mockInstitution);
      const controller = await setupController(prismaMock);

      const result = await controller.findInstitution(mockInstitution.id);

      expect(result.ror).toBe('03esj4g97');
      expect(result.city).toBe('Hanoi');
    });

    it('refuses an institution that is not there', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.institutions.findFirst.mockResolvedValue(null);
      const controller = await setupController(prismaMock);

      await expect(
        controller.findInstitution('44444444-4444-4444-4444-444444444444'),
      ).rejects.toBeInstanceOf(CodedHttpException);

      try {
        await controller.findInstitution(
          '44444444-4444-4444-4444-444444444444',
        );
      } catch (error) {
        expect((error as CodedHttpException).getStatus()).toBe(
          HttpStatus.NOT_FOUND,
        );
        expect((error as CodedHttpException).message).toBe(
          domainErrorCodes.reference.institutionNotFound,
        );
      }
    });
  });

  describe('findDepartments', () => {
    it('returns every department when no institution is given', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.departments.findMany.mockResolvedValue([mockDepartment]);
      const controller = await setupController(prismaMock);

      const result = await controller.findDepartments({});

      expect(prismaMock.departments.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { is_active: true } }),
      );
      expect(result[0]?.name).toBe('Faculty of Information Technology');
    });

    it('offers the departments of the institution and the platform-wide ones', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.departments.findMany.mockResolvedValue([]);
      const controller = await setupController(prismaMock);

      await controller.findDepartments({
        institutionId: mockInstitution.id,
      });

      expect(prismaMock.departments.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            is_active: true,
            OR: [
              { institution_id: mockInstitution.id },
              { institution_id: null },
            ],
          },
        }),
      );
    });
  });

  describe('findPositions', () => {
    it('returns the positions', async () => {
      const prismaMock = createPrismaMock();
      prismaMock.positions.findMany.mockResolvedValue([mockPosition]);
      const controller = await setupController(prismaMock);

      const result = await controller.findPositions();

      expect(prismaMock.positions.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { is_active: true } }),
      );
      expect(result[0]?.nameVi).toBe('Giảng viên');
    });
  });
});
