import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export enum CardCategory {
  DEBIT = 'DEBIT',
  CREDIT = 'CREDIT',
  VIRTUAL = 'VIRTUAL',
}

export enum CardTier {
  DEBIT = 'DEBIT',
  KYRO_RED = 'KyroRed',
  KYRO_GOLD = 'KyroGold',
  KYRO_PLATINIUM = 'KyroPlatinium',
  KYRO_BLACK = 'KyroBlack',
  VIRTUAL = 'VIRTUAL',
}

@Entity('cards')
export class Card {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: CardCategory,
  })
  category: CardCategory;

  @Column({
    type: 'enum',
    enum: CardTier,
  })
  tier: CardTier;

  @Column({ type: 'varchar', length: 80 })
  productName: string;

  @Column({ type: 'varchar', length: 16 })
  cardNumber: string;

  @Column({ type: 'varchar', length: 18 })
  clabe: string;

  @Column({ type: 'varchar', length: 5 })
  expirationDate: string;

  @Column({ type: 'varchar', length: 100 })
  holderName: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  creditLimit: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  usedBalance: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  balance: number;

  @CreateDateColumn()
  createdAt: Date;

  @DeleteDateColumn()
  deletedAt: Date | null;

  @ManyToOne(() => User, (user) => user.cards, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: User;
}
